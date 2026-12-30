import { createBridge } from "./bridge.js";
import { createEventPump } from "./event-pump.js";
import { createSharedReads } from "./shared-reads.js";
import { watchHostTheme } from "./theme-watch.js";
import { findComposerToolbarAnchor, findProviderFormAnchor, resolveSettingsSlotTarget } from "./contracts.js";
import {
  createRedactor,
  PluginError,
  type AttachmentPick,
  type BridgeCallOptions,
  type BrowserHost,
  type BrowserView,
  type Cleanup,
  type CommandInfo,
  type Disposable,
  type EntryDefinition,
  type EntryMountHost,
  type HandoffInput,
  type HandoffPreview,
  type HandoffResult,
  type LayoutHost,
  type MainAreaHandle,
  type MainAreaHost,
  type PlannerOptions,
  type PlannerThread,
  type PluginActivationEvent,
  type PluginBlobData,
  type PluginBlobListResult,
  type PluginBlobMeta,
  type PluginContext,
  type PluginContributes,
  type PluginExecutionMode,
  type PluginIdentity,
  type PluginHostInfo,
  type PluginModule,
  type PluginNetDownloadInit,
  type PluginNetDownloadResult,
  type PluginTheme,
  type PluginThemeTokens,
  type ResizeHudOptions,
  type ResizeHudResult,
  type RightPanelHandle,
  type RightPanelHost,
  type RuntimeRequest,
  type SessionContinueInput,
  type SessionHistoryPage,
  type SessionPromptsInput,
  type SessionWaitInput,
  type SessionWatchOptions,
  type SettingsModule,
  type SettingsSlotHost,
  type SettingsSlotMountOptions,
  type SettingsSlotSection,
  type SidebarNavDefinition,
  type SidebarNavHost,
  type SlotElement,
  type SlotName,
  type TaskUnwatchOptions,
  type TaskWatchOptions,
  type TaskWatchResult,
} from "./context.js";
import { DecorationHub, type DecorationTarget } from "./decoration.js";
import { createFaultBreaker, type FaultDecision, type PluginFaultBreaker } from "./fault-breaker.js";
import {
  mountSandboxFrame,
  type SandboxFrameHandle,
  type SandboxSlot,
  type SandboxUserActionRequest,
} from "./sandbox.js";
import { normalizeSettingsSchemaFields, renderSchemaSettings } from "./schema-settings.js";
import { Scope } from "./scope.js";
import {
  createUIKit,
  ensureUIKitStyles,
  type UIKitOverlayMountResult,
  type UIKitStylesHandle,
} from "./ui/kit.js";

/**
 * One runtime serves every installed plugin in this renderer. Slot mount points
 * are registered once by the host, and a plugin only receives the ones its grant
 * covers; an ungranted slot is refused by the runtime as well as by the core, so
 * a manifest/consent mismatch cannot end in a silent permission escalation.
 */
export interface PluginInstallOptions {
  id: string;
  version: string;
  apiVersion?: number;
  revision?: number | string;
  granted: string[];
  token: string;
  contributes?: PluginContributes;
  activationEvents?: readonly string[];
  executionMode?: PluginExecutionMode;
  frameSource?: string;
}

export interface LazyPluginRegistration {
  id: string;
  version: string;
  apiVersion?: number;
  revision?: number | string;
  granted: string[];
  token?: string;
  resolveToken?: () => Promise<string>;
  contributes?: PluginContributes;
  activationEvents?: readonly string[];
  executionMode?: PluginExecutionMode;
  frameSource?: string;
  load: () => Promise<{ module?: PluginModule; token?: string; frameSource?: string }>;
}

export interface SandboxPluginModuleMeta {
  id: string;
  contributes?: PluginContributes;
  granted: string[];
  title?: string;
  kitStylesText?: string;
  onFault?: (error: Error) => void;
}

const sandboxFaultReporters = new WeakMap<PluginContext, (error: unknown) => void>();
const sandboxReadyHooks = new WeakMap<
  PluginContext,
  {
    readyTimeoutMs?: number;
    authorizeUserAction?: (request: SandboxUserActionRequest) => Promise<boolean> | boolean;
    trackSurfaceReady(ready: Promise<void>): void;
  }
>();

function mountSandboxSurface(
  ctx: PluginContext,
  container: HTMLElement,
  slot: SandboxSlot,
  entryId: string,
  title: string,
  frameSource: string,
  granted: readonly string[],
  meta: SandboxPluginModuleMeta,
): Disposable {
  let disposed = false;
  const readyHook = sandboxReadyHooks.get(ctx);
  const handle: SandboxFrameHandle = mountSandboxFrame({
    container,
    frameSource,
    plugin: ctx.plugin,
    slot,
    entryId,
    granted,
    theme: () => ctx.ui.theme(),
    context: ctx,
    title,
    baseStyles: meta.kitStylesText,
    readyTimeoutMs: readyHook?.readyTimeoutMs,
    authorizeUserAction: readyHook?.authorizeUserAction,
    onFault: error => {
      meta.onFault?.(error);
      sandboxFaultReporters.get(ctx)?.(error);
    },
  });
  readyHook?.trackSurfaceReady(handle.ready);
  const themeSubscription = ctx.ui.onThemeChange?.(nextTheme => handle.updateTheme(nextTheme));
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      themeSubscription?.dispose();
      handle.dispose();
    },
  };
}

export function createSandboxPluginModule(
  frameSource: string,
  meta: SandboxPluginModuleMeta,
): { module: PluginModule; settingsModule?: SettingsModule } {
  const granted = [...meta.granted];
  const fallbackTitle = meta.title?.trim() || meta.id;

  const module: PluginModule = {
    async activate(ctx: PluginContext) {
      const activeRightPanels = new Map<string, RightPanelHandle>();
      let activeMainArea: MainAreaHandle | null = null;
      const handles: Disposable[] = [];
      const registeredCommandIds: string[] = [];
      let primarySlot: string = ctx.rightPanel ? "right-panel" : "main-area";
      let primaryEntryId = "main";
      let primaryTitle = fallbackTitle;

      const openInRightPanel = (entryId: string, title: string) => {
        if (!ctx.rightPanel) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有挂载右侧面板的能力");
        }
        let panel = activeRightPanels.get(entryId);
        if (!panel) {
          panel = ctx.rightPanel.mount({
            title,
            render(el) {
              return mountSandboxSurface(
                ctx,
                el,
                "right-panel",
                entryId,
                title,
                frameSource,
                granted,
                meta,
              );
            },
          });
          activeRightPanels.set(entryId, panel);
        }
        panel.open();
      };

      const openInMainArea = (entryId: string, title: string) => {
        if (!ctx.mainArea) {
          throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有挂载主区域的能力");
        }
        activeMainArea?.dispose();
        activeMainArea = ctx.mainArea.mount({
          mode: "page",
          render(el) {
            return mountSandboxSurface(
              ctx,
              el,
              "main-area",
              entryId,
              title,
              frameSource,
              granted,
              meta,
            );
          },
        });
      };

      const openTarget = (slot: string, entryId: string, title: string) => {
        if (slot === "main-area" || slot === "sidebar-nav") {
          if (ctx.mainArea) {
            openInMainArea(entryId, title);
            return;
          }
          if (ctx.rightPanel) {
            openInRightPanel(entryId, title);
            return;
          }
        } else {
          if (ctx.rightPanel) {
            openInRightPanel(entryId, title);
            return;
          }
          if (ctx.mainArea) {
            openInMainArea(entryId, title);
            return;
          }
        }
        throw new PluginError(409, "PLUGIN_SURFACE_UNAVAILABLE", "当前宿主未提供可用的沙箱面板容器");
      };

      const contributedEntries = meta.contributes?.entries ?? [];
      let registeredAny = false;

      for (const item of contributedEntries) {
        if (!item?.id) continue;
        const title = item.title?.trim() || fallbackTitle;
        if (item.slot === "sidebar-nav" && granted.includes("ui:sidebar-nav") && ctx.sidebarNav) {
          if (!registeredAny) {
            primarySlot = "sidebar-nav";
            primaryEntryId = item.id;
            primaryTitle = title;
          }
          handles.push(
            ctx.sidebarNav.add({
              id: item.id,
              title,
              icon: item.icon,
              open: () => openTarget("sidebar-nav", item.id, title),
            }),
          );
          registeredAny = true;
        } else if (
          (item.slot === "entry" || item.slot === "right-panel" || item.slot === "main-area")
          && granted.includes("ui:entry")
          && ctx.entry
        ) {
          if (!registeredAny) {
            primarySlot = item.slot;
            primaryEntryId = item.id;
            primaryTitle = title;
          }
          handles.push(
            ctx.entry.add({
              id: item.id,
              title,
              icon: item.icon,
              open: () => openTarget(item.slot, item.id, title),
            }),
          );
          registeredAny = true;
        }
      }

      if (!registeredAny) {
        if (granted.includes("ui:entry") && ctx.entry && (ctx.rightPanel || ctx.mainArea)) {
          const defaultSlot = ctx.rightPanel ? "right-panel" : "main-area";
          primarySlot = defaultSlot;
          handles.push(
            ctx.entry.add({
              id: "main",
              title: fallbackTitle,
              open: () => openTarget(defaultSlot, "main", fallbackTitle),
            }),
          );
        } else if (granted.includes("ui:sidebar-nav") && ctx.sidebarNav && (ctx.mainArea || ctx.rightPanel)) {
          const defaultSlot = ctx.mainArea ? "main-area" : "right-panel";
          primarySlot = defaultSlot;
          handles.push(
            ctx.sidebarNav.add({
              id: "main",
              title: fallbackTitle,
              open: () => openTarget(defaultSlot, "main", fallbackTitle),
            }),
          );
        } else if (granted.includes("ui:right-panel") && ctx.rightPanel) {
          primarySlot = "right-panel";
          const panel = ctx.rightPanel.mount({
            title: fallbackTitle,
            render(el) {
              return mountSandboxSurface(
                ctx,
                el,
                "right-panel",
                "main",
                fallbackTitle,
                frameSource,
                granted,
                meta,
              );
            },
          });
          activeRightPanels.set("main", panel);
        } else if (granted.includes("ui:main-area") && ctx.mainArea) {
          primarySlot = "main-area";
          openInMainArea("main", fallbackTitle);
        }
      }

      if (ctx.plugin.surface === "popout") {
        const existingPanel = activeRightPanels.get(primaryEntryId) ?? activeRightPanels.get("main");
        if (existingPanel) {
          existingPanel.open();
        } else if (ctx.rightPanel) {
          openInRightPanel(primaryEntryId, primaryTitle);
        } else if (ctx.mainArea) {
          openInMainArea(primaryEntryId, primaryTitle);
        }
      }

      const contributedCommands = meta.contributes?.commands ?? [];
      if (granted.includes("commands") && ctx.commands && contributedCommands.length > 0) {
        for (const cmd of contributedCommands) {
          if (!cmd?.id) continue;
          const cmdTitle = cmd.title?.trim() || primaryTitle;
          try {
            await ctx.commands.register(cmd.id, {
              title: cmdTitle,
              run: () => {
                openTarget(primarySlot, primaryEntryId, primaryTitle);
                return { opened: true, entryId: primaryEntryId };
              },
            });
            registeredCommandIds.push(cmd.id);
          } catch (error) {
            ctx.log("warn", `沙箱插件注册命令 ${cmd.id} 失败：${error instanceof Error ? error.message : String(error)}`);
          }
        }
      }

      return () => {
        for (const cmdId of registeredCommandIds.splice(0, registeredCommandIds.length)) {
          try { void ctx.commands?.unregister(cmdId).catch(() => {}); } catch {}
        }
        for (const handle of handles.splice(0, handles.length)) {
          try { handle.dispose(); } catch {}
        }
        for (const panel of activeRightPanels.values()) {
          try { panel.dispose(); } catch {}
        }
        activeRightPanels.clear();
        if (activeMainArea) {
          try { activeMainArea.dispose(); } catch {}
          activeMainArea = null;
        }
      };
    },
  };

  const settingsModule: SettingsModule | undefined = granted.includes("ui:settings")
    ? {
      renderSettings(ctx: PluginContext, element: HTMLElement) {
        return mountSandboxSurface(
          ctx,
          element,
          "settings",
          "settings",
          `${fallbackTitle} 设置`,
          frameSource,
          granted,
          meta,
        );
      },
    }
    : undefined;

  return settingsModule ? { module, settingsModule } : { module };
}

export interface RuntimeOptions {
  /** Slot element providers, keyed by slot. A missing slot is simply unavailable. */
  slots: Partial<Record<SlotName, () => SlotElement | null>>;
  /** Transport for core requests. The runtime never calls fetch directly. */
  request: RuntimeRequest;
  host?: { version?: string; features?: readonly string[] };
  theme?: () => PluginTheme;
  /** Optional explicit document for headless tests or isolated containers. */
  document?: Document;
  /** Full UI Kit CSS text injected into light DOM when host slots mount. */
  kitStylesText?: string;
  surface?: "host" | "popout";
  instanceId?: string;
  platformLimitations?: PluginIdentity["platformLimitations"];
  /** Optional shared fault breaker so host and runtime maintain one circuit-breaker state. */
  faultBreaker?: PluginFaultBreaker;
  /** Called for every failure the runtime isolates from the rest of the page. */
  onError?: (id: string, error: unknown) => void;
  /** Called after the fault breaker evaluates a non-passive plugin error. */
  onFault?: (
    id: string,
    error: unknown,
    decision: FaultDecision,
    meta?: { token?: string; revision?: number | string },
  ) => void;
  /** Called when the fault breaker trips and automatically deactivates the plugin. */
  onFaultTrip?: (id: string, error: unknown, decision: FaultDecision) => void;
  /** Called after a plugin finishes activate() and reports readiness to the core. */
  onActivated?: (id: string, info: { token: string; revision?: number | string }) => void | Promise<void>;
  /** Called after a schema-driven plugin settings form saves every field successfully. */
  onPluginSettingsSaved?: (token: string) => void;
  /** Called when the core indicates a plugin sync is required (for example after rollback). */
  onSyncRequired?: (reason?: string, detail?: unknown) => void | Promise<void>;
  /**
   * API v2 host surfaces. Each one is optional: a renderer that does not provide
   * a surface simply refuses the matching call, which keeps the runtime usable in
   * tests and in a plain browser preview.
   */
  entryHost?: EntryMountHost;
  sidebarNavHost?: SidebarNavHost;
  mainAreaHost?: MainAreaHost;
  rightPanelHost?: RightPanelHost;
  layoutHost?: LayoutHost;
  settingsSlotHost?: SettingsSlotHost;
  browserHost?: BrowserHost;
  /** File picker for host surfaces that provide one; `attachments.pick` uses a renderer file input. */
  pickFiles?: () => Promise<Array<{ path: string; name: string }>>;
  /** Native directory picker for workspace/project selection. */
  pickDirectory?: (options?: { title?: string; defaultPath?: string }) => Promise<string | null>;
  /** Navigates to the official settings dialog (optional tab key such as "general"). */
  openSettings?: (tab?: string) => Promise<void>;
  openSession?: (id: string, callOptions?: BridgeCallOptions) => Promise<void>;
  openSessionBeside?: (id: string, sourceId: string) => Promise<void>;
  activeSession?: () => string;
  authorizeSandboxUserAction?: (request: SandboxUserActionRequest) => Promise<boolean> | boolean;
  windowHost?: {
    popout(pluginId: string): Promise<void>;
    close(): Promise<void>;
    openHud?(pluginId: string): Promise<void>;
    closeHud?(pluginId: string): Promise<void>;
    setAlwaysOnTop?(pinned: boolean): Promise<boolean>;
    getAlwaysOnTop?(): Promise<boolean>;
    resizeHud?(height: number, options?: ResizeHudOptions): Promise<ResizeHudResult | void>;
  };
  commandHost?: {
    register(pluginId: string, name: string, token?: string): Promise<unknown>;
    unregister(pluginId: string, name: string, token?: string): Promise<unknown>;
    invoke(pluginId: string, name: string, args: unknown, token?: string): Promise<unknown>;
  };
  /** Optional reader for a plugin's own static files under `assets/`. */
  readAsset?: (
    pluginId: string,
    assetPath: string,
    callOptions?: BridgeCallOptions,
  ) => Promise<{ source: string; encoding?: "utf8" | "base64" }>;
  /** Retry backoff delays (ms) when `report.ready` fails transiently. */
  readyRetryDelaysMs?: readonly number[];
  /** Deadline (ms) for plugin module load, activate() and initial async mounts. Defaults to 15000. */
  activationTimeoutMs?: number;
}

export interface ActivePlugin {
  id: string;
  theme(): PluginTheme;
  /**
   * Mounts the plugin's settings module (and/or declarative settingsSchema) into a
   * container the caller owns. The returned handle disposes the module and empties
   * the container, so a detail page that closes cannot leave either a live scope
   * or stale nodes behind.
   */
  mountSettings(
    module: SettingsModule | null | undefined,
    element: HTMLElement,
    options?: { signal?: AbortSignal },
  ): Promise<Disposable>;
  dispose(): void;
}

/** Maps a granted capability to the slot it unlocks. */
const SLOT_CAPABILITY: Record<SlotName, string> = {
  sidebar: "ui:sidebar",
  settings: "ui:settings",
  thinking: "ui:thinking",
  message: "ui:message",
  floating: "ui:floating",
  "settings-slot": "ui:settings-slot",
  "composer-toolbar": "ui:composer-toolbar",
  "provider-form": "ui:provider-form",
  "account-menu": "ui:floating",
};

export const SETTINGS_SLOT_SECTIONS: ReadonlySet<SettingsSlotSection> = new Set([
  "account",
  "agent-permissions",
  "agent-subagent",
  "lab",
  "plugins",
  "general",
  "cache",
]);

export function shouldActivateOnStartup(activationEvents?: readonly string[]): boolean {
  if (!Array.isArray(activationEvents) || activationEvents.length === 0) return true;
  return activationEvents.includes("onStartup");
}

export function ensureFloatingLayer(doc?: Document | null): HTMLElement | null {
  const targetDoc = doc ?? (typeof document !== "undefined" ? document : null);
  if (!targetDoc || !targetDoc.body) return null;
  const existing = targetDoc.querySelector?.("#ekdp-floating-layer") as HTMLElement | null;
  if (existing) {
    existing.style.position = "fixed";
    existing.style.inset = "0";
    existing.style.pointerEvents = "none";
    existing.style.zIndex = "9000";
    return existing;
  }
  const layer = targetDoc.createElement("div");
  layer.id = "ekdp-floating-layer";
  layer.className = "ekdp-floating-layer";
  layer.setAttribute?.("data-ekdp-floating-layer", "true");
  layer.setAttribute?.("data-ekdp-managed", "true");
  layer.style.position = "fixed";
  layer.style.inset = "0";
  layer.style.pointerEvents = "none";
  layer.style.zIndex = "9000";
  targetDoc.body.append(layer);
  return layer;
}

const DIRECTORY_PICKER_CAPABILITIES = [
  "schedule:manage", "sessions:send", "handoff", "attachments", "planner:run",
  "ui:main-area", "ui:right-panel", "ui:sidebar", "ui:settings", "ui:floating", "ui:settings-slot", "ui:composer-toolbar", "ui:provider-form",
];
const OPEN_SETTINGS_CAPABILITIES = [
  "ui:main-area", "ui:sidebar-nav", "ui:right-panel", "ui:sidebar", "ui:settings", "ui:entry", "ui:floating", "ui:settings-slot", "ui:composer-toolbar", "ui:provider-form", "schedule:manage",
];

const PLUGIN_ASSET_MIME_TYPE = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+\/[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const INSTANCE_CLEANUP_ACTIONS = new Set([
  "attachments.release",
  "commands.unregister",
  "recovery.unwatch",
  "sessions.unwatch",
  "tasks.unwatch",
]);

const FAULT_REPORTED_SYMBOL = Symbol.for("ekdp.faultReported");
const FAULT_FATAL_REPORTED_SYMBOL = Symbol.for("ekdp.faultFatalReported");
const DEFAULT_READY_RETRY_DELAYS_MS: readonly number[] = [1000, 2000, 4000, 8000, 15000];

interface LazyEntryState {
  registration: LazyPluginRegistration;
  generation: number;
  placeholderScope: Scope;
  activatingPromise: Promise<ActivePlugin> | null;
  cancelled: boolean;
  placeholderClosed: boolean;
  commands: LazyCommandRegistration[];
}

interface LazyCommandRegistration {
  name: string;
  localKey: string;
  localEntry: { ownerId: string; command: string; title?: string };
  token: string;
  registration: Promise<void> | null;
  registered: boolean;
  releaseRequested: boolean;
  committed: boolean;
}

interface DeferredActivationError {
  rawError: unknown;
  error: Error;
  code: string;
  message: string;
}

interface ActivationInstance {
  readonly id: string;
  readonly generation: number;
  readonly token: string;
  readonly revision: number | string | undefined;
  readonly scope: Scope;
  readonly lifecycleController: AbortController;
  activePlugin: ActivePlugin | null;
  activatingEntry: ActivatingEntry | null;
  pendingInitialMounts: Set<symbol>;
  readyPending: boolean;
  readyReported: boolean;
  readyController?: AbortController;
  readyAttempts: number;
  readyRetryTimer: ReturnType<typeof setTimeout> | null;
  disposing: boolean;
  disposed: boolean;
}

type FaultOrigin =
  | {
    kind: "activation";
    instance: ActivationInstance;
    finalizingActivationFailure?: boolean;
  }
  | {
    kind: "lazy";
    state: LazyEntryState;
    token: string;
    revision: number | string | undefined;
  };

interface ActivatingEntry {
  instance: ActivationInstance;
  promise: Promise<ActivePlugin>;
  scope: Scope;
  cancelled: boolean;
  failed: boolean;
  failure: unknown;
  mountFailure: Error | null;
  deferredErrors: DeferredActivationError[];
  pendingMounts: Set<Promise<void>>;
  cancel: () => void;
}

function installIdentityKey(version: string, revision?: number | string): string {
  return `${version}|${revision === undefined ? "" : String(revision)}`;
}

function isPromiseLike<T = unknown>(value: unknown): value is PromiseLike<T> {
  return Boolean(
    value
    && (typeof value === "object" || typeof value === "function")
    && typeof (value as { then?: unknown }).then === "function",
  );
}

function disposeCleanupResult(cleanup: unknown): void {
  if (!cleanup) return;
  try {
    if (typeof cleanup === "function") {
      (cleanup as () => void)();
    } else if (typeof cleanup === "object" && "dispose" in cleanup && typeof (cleanup as Disposable).dispose === "function") {
      (cleanup as Disposable).dispose();
    }
  } catch {
    void 0;
  }
}

function pluginDisabledError(): PluginError {
  return new PluginError(409, "PLUGIN_DISABLED", "插件已停用");
}

function scopedRelease(scope: Scope, release: () => void): () => void {
  let released = false;
  const wrapped = () => {
    if (released) return;
    released = true;
    scope.remove(wrapped);
    release();
  };
  return wrapped;
}

function browserViewClosedError(): PluginError {
  return new PluginError(409, "PLUGIN_BROWSER_VIEW_CLOSED", "网页视图已关闭");
}

function combineAbortSignals(
  callerSignal: AbortSignal | undefined,
  lifecycleSignal: AbortSignal,
): AbortSignal {
  return callerSignal ? AbortSignal.any([callerSignal, lifecycleSignal]) : lifecycleSignal;
}

function unwrapActionPayload(result: unknown): Record<string, unknown> | null {
  if (!result || typeof result !== "object") return null;
  const record = result as Record<string, unknown>;
  if (record.value && typeof record.value === "object") {
    return record.value as Record<string, unknown>;
  }
  return record;
}

export function createPluginRuntime(options: RuntimeOptions) {
  const host: PluginHostInfo = Object.freeze({
    version: options.host?.version ?? "",
    features: Object.freeze([...new Set(options.host?.features ?? [])]),
  });
  const hub = new DecorationHub();
  const active = new Map<string, ActivePlugin>();
  const activating = new Map<string, ActivatingEntry>();
  const lazyEntries = new Map<string, LazyEntryState>();
  const registeredEntries = new Map<string, EntryDefinition>();
  const registeredSidebarNavs = new Map<string, SidebarNavDefinition>();
  const currentGeneration = new Map<string, number>();
  let generationSeq = 0;
  const lastPluginIdentity = new Map<string, string>();
  const localCommands = new Map<string, { ownerId: string; command: string; title?: string }>();
  const reportedErrors = new WeakSet<object>();
  const reportedFatalErrors = new WeakSet<object>();
  const docStyleHandles = new Map<Document, UIKitStylesHandle>();
  const activeFloatingLayers = new Set<HTMLElement>();
  const dynamicSlotMounts = new Set<{ slot: SlotName; sync(): void; dispose(): void }>();
  let floatingZIndexSeq = 9500;
  let floatingOverlayCount = 0;
  const faultBreaker = options.faultBreaker ?? createFaultBreaker();
  // Command bodies live here, keyed by owner and name. Go owns the registry and
  // the authorization; this map is the actual code, and it only ever holds
  // functions the owning plugin registered in its own scope.
  const handlers = new Map<string, (args: unknown) => unknown>();
  const theme = options.theme ?? defaultTheme;
  const resolveDoc = (): Document | null => options.document ?? (typeof document !== "undefined" ? document : null);
  const reads = createSharedReads();
  const pump = createEventPump<FaultOrigin>(
    (id, error, code, message, origin) => {
      if (code === "PLUGIN_EVENT_POLL_FAILED") {
        if (!isOriginCurrent(id, origin)) return;
        const diagnostic = tagErrorWithCode(error, code, message);
        if (options.onError) options.onError(id, diagnostic);
        else console.warn(`[plugin:${id}] ${code}`, message, diagnostic);
        return;
      }
      reportFailure(id, error, code, message, { origin });
    },
    reads.invalidate,
    reads.clear,
  );
  const themeSubscribers = new Set<(current: PluginTheme) => void>();
  let themeWatch: Disposable | undefined;
  let themeSignature = "";

  function subscribeTheme(owner: Scope, listener: (current: PluginTheme) => void): Disposable {
    if (!themeWatch) {
      themeSignature = JSON.stringify(theme());
      themeWatch = watchHostTheme(resolveDoc(), () => {
        const current = theme();
        const nextSignature = JSON.stringify(current);
        if (nextSignature === themeSignature) return;
        themeSignature = nextSignature;
        for (const subscriber of [...themeSubscribers]) {
          if (!themeSubscribers.has(subscriber)) continue;
          try { subscriber({ scheme: current.scheme, tokens: { ...current.tokens } }); } catch {}
        }
      });
    }
    const subscription = (current: PluginTheme) => listener(current);
    themeSubscribers.add(subscription);
    const dispose = scopedRelease(owner, () => {
      if (!themeSubscribers.delete(subscription) || themeSubscribers.size) return;
      themeWatch?.dispose();
      themeWatch = undefined;
    });
    const handle = { dispose };
    owner.add(handle);
    return handle;
  }

  function ensureDocumentKitStyles(doc: Document | null | undefined): void {
    if (!doc || docStyleHandles.has(doc)) return;
    docStyleHandles.set(doc, ensureUIKitStyles(doc, { cssText: options.kitStylesText, theme }));
  }

  function cleanupFloatingLayerIfEmpty(layer: unknown): void {
    const el = layer as HTMLElement | null | undefined;
    if (!el) return;
    const childCount = Array.isArray(el.children)
      ? el.children.length
      : (el.children?.length ?? el.childNodes?.length ?? 0);
    if (childCount === 0) {
      const managed = el.getAttribute?.("data-ekdp-managed") === "true"
        && el.getAttribute?.("data-ekdp-floating-layer") === "true";
      if (managed) el.remove?.();
      activeFloatingLayers.delete(el);
      if (floatingOverlayCount <= 0) {
        floatingOverlayCount = 0;
        floatingZIndexSeq = 9500;
      }
    }
  }

  function acquireFloatingLayer(): HTMLElement | null {
    const provider = options.slots?.floating;
    let layer: HTMLElement | null;
    if (typeof provider === "function") {
      layer = (provider() as unknown as HTMLElement | null | undefined) ?? null;
    } else if (provider && typeof provider === "object") {
      layer = provider as unknown as HTMLElement;
    } else if (provider === undefined) {
      layer = ensureFloatingLayer(resolveDoc());
    } else {
      layer = null;
    }
    if (!layer) return null;
    ensureDocumentKitStyles(layer.ownerDocument ?? resolveDoc());
    activeFloatingLayers.add(layer);
    return layer;
  }

  function isOwnedContainer(ownedContainers: Set<HTMLElement>, candidate: HTMLElement | null | undefined): boolean {
    if (!candidate) return false;
    const doc = candidate.ownerDocument ?? resolveDoc();
    if (doc && (candidate === doc.body || candidate === doc.documentElement)) return false;
    if (ownedContainers.has(candidate)) return true;
    for (const root of ownedContainers) {
      if (root === candidate) return true;
      if (typeof root.contains === "function" && root.contains(candidate)) return true;
      let cursor: HTMLElement | null | undefined = candidate.parentElement;
      while (cursor) {
        if (cursor === root) return true;
        cursor = cursor.parentElement;
      }
    }
    return false;
  }

  function mountPluginOverlay(
    pluginId: string,
    granted: string[],
    ownedContainers: Set<HTMLElement>,
    overlay: HTMLElement,
    meta: { kind: "drawer" | "modal"; title: string; target?: HTMLElement | null },
  ): UIKitOverlayMountResult {
    if (meta.target) {
      if (!isOwnedContainer(ownedContainers, meta.target)) {
        throw new PluginError(
          403,
          "PLUGIN_CAPABILITY_DENIED",
          "插件只能将弹窗或抽屉挂载到自身受管容器内，禁止直接写入宿主或 document.body",
        );
      }
      ensureDocumentKitStyles(meta.target.ownerDocument ?? resolveDoc());
      meta.target.append(overlay);
      return {
        container: meta.target,
        dispose() {
          overlay.remove?.();
        },
      };
    }
    if (!granted.includes("ui:floating")) {
      throw new PluginError(
        403,
        "PLUGIN_CAPABILITY_DENIED",
        `插件没有 ui:floating 能力，无法在宿主浮层创建 ${meta.kind}`,
      );
    }
    const layer = acquireFloatingLayer();
    if (!layer || !layer.ownerDocument) {
      throw new PluginError(409, "PLUGIN_FLOATING_UNAVAILABLE", "当前宿主没有可用的浮层容器");
    }
    const wrapper = layer.ownerDocument.createElement("div");
    wrapper.className = "ekdp-slot ekdp-slot-floating ekdp-kit-overlay-host";
    wrapper.dataset.ekdpPlugin = pluginId;
    wrapper.dataset.ekdpOverlayKind = meta.kind;
    wrapper.style.pointerEvents = "auto";
    wrapper.style.position = "fixed";
    wrapper.style.inset = "0";
    const zIndex = floatingZIndexSeq;
    floatingZIndexSeq += 1;
    floatingOverlayCount += 1;
    wrapper.style.zIndex = String(zIndex);
    overlay.style.zIndex = String(zIndex);
    wrapper.append(overlay);
    layer.append(wrapper);
    let released = false;
    return {
      container: wrapper,
      dispose() {
        if (released) return;
        released = true;
        floatingOverlayCount = Math.max(0, floatingOverlayCount - 1);
        overlay.remove?.();
        wrapper.remove?.();
        cleanupFloatingLayerIfEmpty(layer);
      },
    };
  }

  function grantedSlots(granted: string[]): SlotName[] {
    return (Object.keys(SLOT_CAPABILITY) as SlotName[]).filter(slot => granted.includes(SLOT_CAPABILITY[slot]));
  }

  function resetFaultBreakerIfRevisionChanged(id: string, version: string, revision?: number | string): void {
    const nextKey = installIdentityKey(version, revision);
    const prevKey = lastPluginIdentity.get(id);
    if (prevKey !== undefined && prevKey !== nextKey) {
      faultBreaker.reset(id);
    }
    lastPluginIdentity.set(id, nextKey);
  }

  function isInstanceLive(instance: ActivationInstance): boolean {
    if (instance.disposing || instance.disposed) return false;
    if (currentGeneration.get(instance.id) !== instance.generation) return false;
    const matchesActive = instance.activePlugin !== null && active.get(instance.id) === instance.activePlugin;
    const matchesActivating =
      instance.activatingEntry !== null
      && activating.get(instance.id) === instance.activatingEntry
      && !instance.activatingEntry.cancelled
      && !instance.activatingEntry.failed;
    return matchesActive || matchesActivating;
  }

  function assertInstanceLive(instance: ActivationInstance): void {
    if (!isInstanceLive(instance)) throw pluginDisabledError();
  }

  function stopInstance(instance: ActivationInstance): void {
    if (instance.disposing || instance.disposed) return;
    instance.disposing = true;
    try {
      instance.scope.dispose();
    } finally {
      instance.disposing = false;
      instance.disposed = true;
      instance.readyPending = false;
      instance.readyController?.abort();
      clearReadyRetryTimer(instance);
      instance.pendingInitialMounts.clear();
      if (!instance.lifecycleController.signal.aborted) {
        instance.lifecycleController.abort(pluginDisabledError());
      }
    }
  }

  async function withInstanceSignal<T>(
    instance: ActivationInstance,
    callerSignal: AbortSignal | undefined,
    work: (signal?: AbortSignal) => Promise<T>,
  ): Promise<T> {
    assertInstanceLive(instance);
    const signal = combineAbortSignals(callerSignal, instance.lifecycleController.signal);
    try {
      const value = await work(signal);
      assertInstanceLive(instance);
      return value;
    } catch (error) {
      if (!isInstanceLive(instance) || instance.lifecycleController.signal.aborted) {
        throw pluginDisabledError();
      }
      throw error;
    }
  }

  function isOriginCurrent(id: string, origin: FaultOrigin): boolean {
    if (origin.kind === "activation") {
      const inst = origin.instance;
      if (inst.id !== id) return false;
      if (origin.finalizingActivationFailure) {
        return (
          !inst.activatingEntry?.cancelled
          && currentGeneration.get(id) === inst.generation
          && !active.has(id)
          && !activating.has(id)
        );
      }
      return isInstanceLive(inst);
    }
    return (
      !origin.state.cancelled
      && lazyEntries.get(id) === origin.state
      && currentGeneration.get(id) === origin.state.generation
    );
  }

  function originIdentity(origin: FaultOrigin): {
    token: string;
    revision: number | string | undefined;
    generation: number;
  } {
    if (origin.kind === "activation") {
      return {
        token: origin.instance.token,
        revision: origin.instance.revision,
        generation: origin.instance.generation,
      };
    }
    return {
      token: origin.token,
      revision: origin.revision,
      generation: origin.state.generation,
    };
  }

  function tagErrorWithCode(error: unknown, defaultCode: string, fallbackMessage?: string): Error {
    if (error instanceof Error) {
      const existing = (error as { code?: unknown }).code;
      if (typeof existing === "string" && existing.trim() !== "") {
        return error;
      }
      const desc = Object.getOwnPropertyDescriptor(error, "code");
      if (!desc || desc.writable || desc.set) {
        try {
          Object.defineProperty(error, "code", {
            value: defaultCode,
            writable: true,
            enumerable: true,
            configurable: true,
          });
          return error;
        } catch {
          // Frozen or non-configurable error object (e.g. DOMException).
        }
      }
      const wrapped = new Error(error.message || fallbackMessage || defaultCode);
      wrapped.name = error.name || "Error";
      if (error.stack) wrapped.stack = error.stack;
      (wrapped as { code?: string; cause?: unknown }).code = defaultCode;
      (wrapped as { cause?: unknown }).cause = error;
      return wrapped;
    }
    const wrapped = new Error(fallbackMessage || String(error));
    (wrapped as { code?: string; cause?: unknown }).code = defaultCode;
    (wrapped as { cause?: unknown }).cause = error;
    return wrapped;
  }

  function markErrorReported(error: object, fatal: boolean): void {
    try {
      (error as Record<symbol, unknown>)[FAULT_REPORTED_SYMBOL] = true;
      if (fatal) {
        (error as Record<symbol, unknown>)[FAULT_FATAL_REPORTED_SYMBOL] = true;
      }
    } catch {
      // Ignore frozen error objects; WeakSet tracking still deduplicates them.
    }
  }

  const readyRetryDelaysMs = options.readyRetryDelaysMs ?? DEFAULT_READY_RETRY_DELAYS_MS;
  const activationTimeoutMs =
    typeof options.activationTimeoutMs === "number"
    && Number.isFinite(options.activationTimeoutMs)
    && options.activationTimeoutMs > 0
      ? options.activationTimeoutMs
      : 15000;

  function withActivationTimeout<T>(
    work: PromiseLike<T>,
    message: string,
    onRegisterCancel?: (cancel: () => void) => void,
  ): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clear = () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timer = null;
        reject(new PluginError(504, "PLUGIN_ACTIVATION_TIMEOUT", message));
      }, activationTimeoutMs);
      (timer as unknown as { unref?: () => void }).unref?.();
    });
    onRegisterCancel?.(clear);
    return Promise.race([Promise.resolve(work), timeoutPromise]).finally(clear);
  }

  function clearReadyRetryTimer(instance: ActivationInstance): void {
    if (instance.readyRetryTimer !== null) {
      clearTimeout(instance.readyRetryTimer);
      instance.readyRetryTimer = null;
    }
  }

  function flushPendingReady(instance: ActivationInstance): Promise<void> {
    if (
      !instance.readyPending
      || instance.readyReported
      || instance.readyController
      || instance.pendingInitialMounts.size > 0
      || !isInstanceLive(instance)
    ) {
      return Promise.resolve();
    }
    // Popout windows share the plugin's token with the main host; only the main
    // host may confirm a pending official update so `.previous` stays available
    // if the main host fails to mount the new version.
    const readySurface: "host" | "popout" = options.surface === "popout" ? "popout" : "host";
    if (readySurface === "popout") {
      instance.readyPending = false;
      clearReadyRetryTimer(instance);
      return Promise.resolve();
    }
    const readyRevision =
      typeof instance.revision === "number"
      && Number.isInteger(instance.revision)
      && instance.revision > 0
        ? instance.revision
        : null;
    if (readyRevision === null || !instance.token) {
      instance.readyPending = false;
      instance.readyReported = true;
      clearReadyRetryTimer(instance);
      return Promise.resolve();
    }
    clearReadyRetryTimer(instance);
    const controller = new AbortController();
    instance.readyController = controller;
    const expectedRevision = readyRevision;
    const expectedGeneration = instance.generation;
    const isStillCurrent = () =>
      isInstanceLive(instance)
      && instance.generation === expectedGeneration
      && instance.revision === expectedRevision;
    const { signal } = controller;
    const timeout = setTimeout(() => controller.abort(), activationTimeoutMs);
    (timeout as unknown as { unref?: () => void }).unref?.();
    const requestPromise = new Promise<unknown>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      options.request("/plugin-runtime/report.ready", {
        token: instance.token,
        params: { revision: expectedRevision, surface: readySurface },
      }, { signal }).then(resolve, reject);
    }).finally(() => {
      clearTimeout(timeout);
      instance.readyController = undefined;
    });
    const retryOrRollback = (error: unknown) => {
      if (!isStillCurrent() || instance.readyReported || !instance.readyPending) return;
      const retryIndex = instance.readyAttempts;
      if (retryIndex >= readyRetryDelaysMs.length) {
        instance.readyPending = false;
        const code = "PLUGIN_READY_FAILED";
        const message = "核心未确认插件激活，请回滚未确认的更新";
        options.onError?.(instance.id, tagErrorWithCode(error, code, message));
        void Promise.resolve().then(() => {
          if (!isStillCurrent()) return;
          return options.request("/plugin-runtime/report.error", {
            token: instance.token,
            params: { revision: expectedRevision, fatal: true, pendingUpdateOnly: true, code, message },
          });
        }).then(result => {
          if (!isStillCurrent()) return;
          const payload = unwrapActionPayload(result);
          return options.onSyncRequired?.(payload?.rolledBack === true ? "rollback" : "ready-failed", payload);
        }, failure => {
          if (!isStillCurrent()) return;
          const retryError = tagErrorWithCode(failure, code, "无法向核心请求回滚，请重试");
          options.onError?.(instance.id, retryError);
          if (typeof console !== "undefined") console.warn(`[plugin:${instance.id}] ${code}`, retryError);
          return options.onSyncRequired?.("ready-failed", failure);
        }).catch(() => {});
        return;
      }
      instance.readyAttempts = retryIndex + 1;
      const rawDelay = readyRetryDelaysMs[retryIndex] ?? 1000;
      const delay = Number.isFinite(rawDelay) && rawDelay >= 0 ? rawDelay : 0;
      clearReadyRetryTimer(instance);
      const timer = setTimeout(() => {
        if (instance.readyRetryTimer === timer) {
          instance.readyRetryTimer = null;
        }
        if (!isStillCurrent()) return;
        void flushPendingReady(instance);
      }, delay);
      (timer as unknown as { unref?: () => void }).unref?.();
      instance.readyRetryTimer = timer;
    };
    return requestPromise.then(result => {
      const payload = unwrapActionPayload(result);
      if (payload?.stale === true || (payload?.committed !== true && payload?.recorded !== true)) {
        retryOrRollback(new Error(payload?.stale === true ? "插件激活 revision 已失效" : "核心未返回插件激活确认"));
        return;
      }
      if (!isStillCurrent()) return;
      instance.readyPending = false;
      instance.readyReported = true;
      clearReadyRetryTimer(instance);
    }, retryOrRollback);
  }

  function reportFailure(
    id: string,
    error: unknown,
    code: string,
    message: string,
    reportOptions: { fatal?: boolean; origin: FaultOrigin },
  ): void {
    if (!isOriginCurrent(id, reportOptions.origin)) {
      if (typeof console !== "undefined") console.warn(`[plugin:${id}] stale ${code} ignored`, message, error);
      return;
    }
    // The host reports this code to the core, which records it as the reason a
    // plugin was stopped. A raw error often carries no code of its own, so the
    // failure is tagged here instead of letting it arrive as the generic
    // RENDERER_ERROR with no hint about which phase broke.
    const isFatal = Boolean(reportOptions.fatal) || code === "PLUGIN_ACTIVATION_FAILED";
    const tagged = tagErrorWithCode(error, code, message);
    const rawObject = error && typeof error === "object" ? error : null;
    if (isFatal) {
      if (reportedFatalErrors.has(tagged) || (rawObject && reportedFatalErrors.has(rawObject))) {
        return;
      }
      reportedFatalErrors.add(tagged);
      if (rawObject) reportedFatalErrors.add(rawObject);
    } else if (
      reportedFatalErrors.has(tagged)
      || (rawObject && reportedFatalErrors.has(rawObject))
      || reportedErrors.has(tagged)
      || (rawObject && reportedErrors.has(rawObject))
    ) {
      return;
    }
    const alreadyNotified = reportedErrors.has(tagged) || Boolean(rawObject && reportedErrors.has(rawObject));
    reportedErrors.add(tagged);
    if (rawObject) reportedErrors.add(rawObject);
    markErrorReported(tagged, isFatal);
    if (rawObject) markErrorReported(rawObject, isFatal);
    const { token, revision, generation } = originIdentity(reportOptions.origin);
    if (!alreadyNotified) {
      options.onError?.(id, tagged);
    }
    const decision = isFatal
      ? faultBreaker.recordActivationFailure(id, tagged)
      : faultBreaker.record(id, tagged);
    if (!decision.ignored) {
      const fatal = decision.fatal && options.surface !== "popout";
      if (options.onFault) {
        options.onFault(id, tagged, { ...decision, fatal }, { token, revision });
      } else if (token && revision !== undefined) {
        const params: Record<string, unknown> = {
          code: decision.code,
          message: decision.message,
          fatal,
          revision,
        };
        void Promise.resolve(
          options.request("/plugin-runtime/report.error", { token, params }),
        ).then(async result => {
          const payload = unwrapActionPayload(result);
          if (payload?.rolledBack === true) {
            await options.onSyncRequired?.("rollback", payload);
          }
        }).catch(() => {});
      }
    }
    if (decision.tripped && currentGeneration.get(id) === generation) {
      deactivate(id);
      options.onFaultTrip?.(id, tagged, decision);
    }
    if (typeof console !== "undefined") console.warn(`[plugin:${id}] ${code}`, message, error);
  }


  function requireGrant(granted: string[], capability: string, action: string): void {
    if (!granted.includes(capability)) {
      throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", `插件没有 ${capability} 能力，已拒绝 ${action}`);
    }
  }

  /**
   * Mirrors `EventScopeAllowed` in the core. Session scopes need sessions:read,
   * planner threads need planner:run, and internal scopes map to their exact
   * capability grants. An unlisted scope belongs to nobody, so it is never granted
   * here even if a future core starts publishing it.
   */
  function eventScopeGranted(granted: string[], scope: string): boolean {
    // `activity` is the counters-only stream (turn and tool lifecycle) published
    // by the core: it never carries message text, so it sits with metrics:read
    // rather than sessions:read.
    if (scope === "cache" || scope === "automation" || scope === "activity") {
      return granted.includes("metrics:read");
    }
    if (scope === "keepalive") return granted.includes("automation:manage");
    if (scope === "schedule") return granted.includes("schedule:manage");
    if (scope === "recovery") return granted.includes("recovery:manage") || granted.includes("metrics:read");
    if (scope === "accounts") return granted.includes("accounts:read");
    if (scope === "extbridge") return granted.includes("extbridge:manage");
    if (scope.startsWith("session:")) return granted.includes("sessions:read");
    if (scope.startsWith("planner:")) return granted.includes("planner:run");
    return false;
  }

  function createContext(
    id: string,
    version: string,
    apiVersion: number,
    granted: string[],
    token: string,
    scope: Scope,
    ownedContainers: Set<HTMLElement>,
    instance: ActivationInstance,
  ): PluginContext {
    const activationOrigin: FaultOrigin = { kind: "activation", instance };
    const authorizeBridge = reads.forPlugin(() => isInstanceLive(instance));
    const bridge = createBridge({
      token, granted, request: options.request,
      afterAuthorization: async (action, params, callerSignal, send) => {
        if (INSTANCE_CLEANUP_ACTIONS.has(action)) {
          if (!instance.disposing && !isInstanceLive(instance)) throw pluginDisabledError();
          return authorizeBridge(action, params, callerSignal, send);
        }
        return withInstanceSignal(
          instance,
          callerSignal,
          signal => authorizeBridge(action, params, signal, send),
        );
      },
    });
    // The plugin sees the API version its own manifest declares, not the newest
    // one this host supports: a v1 plugin must not be told it is v2.
    const identity: PluginIdentity = {
      id, version, dataVersion: apiVersion, surface: options.surface ?? "host",
      platformLimitations: options.platformLimitations?.filter(item => granted.includes(item.capability)).map(item => ({ ...item })),
    };
    const slots = grantedSlots(granted);

    const sessionsV2 =
      granted.includes("sessions:approve")
      || granted.includes("sessions:abort")
      || granted.includes("sessions:history")
      || granted.includes("sessions:read")
      || granted.includes("sessions:send")
      ? {
        approve(input: { id: string; interactionId: string; value: unknown; expiresAt?: string | number }) {
          requireGrant(granted, "sessions:approve", "sessions.approve");
          return bridge.call("sessions.approve", input);
        },
        abort(sessionId: string) {
          requireGrant(granted, "sessions:abort", "sessions.abort");
          return bridge.call("sessions.abort", { id: sessionId });
        },
        async open(sessionId: string, callOptions?: BridgeCallOptions): Promise<void> {
          requireGrant(granted, "sessions:read", "sessions.open");
          if (callOptions?.signal?.aborted) {
            throw new PluginError(409, "PLUGIN_ABORTED", "操作已取消");
          }
          const answer = await bridge.call<{ id: string }>("sessions.open", { id: sessionId }, callOptions);
          if (callOptions?.signal?.aborted) {
            throw new PluginError(409, "PLUGIN_ABORTED", "操作已取消");
          }
          if (!options.openSession) throw new PluginError(409, "PLUGIN_SESSION_UNAVAILABLE", "当前宿主不能打开官方会话");
          await options.openSession(answer.id, callOptions);
        },
        openBeside: options.openSessionBeside && granted.includes("sessions:read") ? async (sessionId: string) => {
          requireGrant(granted, "sessions:read", "sessions.open");
          const source = options.activeSession?.();
          if (!source || !sessionId || source === sessionId) throw new PluginError(409, "PLUGIN_SESSION_UNAVAILABLE", "请先选中另一个会话");
          const answer = await bridge.call<{ id: string }>("sessions.open", { id: sessionId });
          if (!isInstanceLive(instance)) throw pluginDisabledError();
          if (source !== options.activeSession?.() || answer?.id !== sessionId) {
            throw new PluginError(409, "PLUGIN_SESSION_CHANGED", "会话发生变化，请重新选择");
          }
          await options.openSessionBeside!(sessionId, source);
        } : undefined,
        activeId(): string {
          requireGrant(granted, "sessions:read", "sessions.activeId");
          return options.activeSession?.() || "";
        },
        async history(input: { id: string; beforeOrdinal?: number; pageSize?: number; agentId?: string }): Promise<SessionHistoryPage> {
          requireGrant(granted, "sessions:history", "sessions.history");
          const page = await bridge.call<SessionHistoryPage>("sessions.history", {
            id: input.id,
            beforeOrdinal: input.beforeOrdinal ?? 0,
            pageSize: input.pageSize ?? 50,
            agentId: input.agentId ?? "main",
          });
          return { ...page, messages: page?.messages ?? [], approvals: page?.approvals ?? [] };
        },
        /**
         * Holds one reference to the session's event stream. The core subscribes
         * to the official stream for the first holder only, so two panes on one
         * session cost one subscription and closing one does not silence the
         * other. Every watch needs exactly one unwatch.
         */
        watch(sessionId: string, watchOptions?: SessionWatchOptions): Promise<{ watching: boolean; sessionId: string }> {
          requireGrant(granted, "sessions:read", "sessions.watch");
          const params: Record<string, unknown> = { id: sessionId };
          if (Array.isArray(watchOptions?.agentIds) && watchOptions.agentIds.length > 0) {
            params.agentIds = watchOptions.agentIds;
          }
          return bridge.call("sessions.watch", params);
        },
        unwatch(sessionId: string, watchOptions?: SessionWatchOptions): Promise<{ watching: boolean; sessionId: string }> {
          requireGrant(granted, "sessions:read", "sessions.unwatch");
          const params: Record<string, unknown> = { id: sessionId };
          if (Array.isArray(watchOptions?.agentIds) && watchOptions.agentIds.length > 0) {
            params.agentIds = watchOptions.agentIds;
          }
          return bridge.call("sessions.unwatch", params);
        },
        prompts(input: SessionPromptsInput): Promise<unknown> {
          requireGrant(granted, "sessions:read", "sessions.prompts");
          return bridge.call("sessions.prompts", input);
        },
        wait(input: SessionWaitInput): Promise<unknown> {
          requireGrant(granted, "sessions:read", "sessions.wait");
          return bridge.call("sessions.wait", input);
        },
        continue(input: SessionContinueInput): Promise<unknown> {
          requireGrant(granted, "sessions:send", "sessions.continue");
          return bridge.call("sessions.continue", input);
        },
      }
      : undefined;

    const toolsV2 = granted.includes("sessions:read")
      ? {
        list(input?: { id?: string; sessionId?: string }): Promise<unknown> {
          requireGrant(granted, "sessions:read", "tools.list");
          return bridge.call("tools.list", input ?? {});
        },
      }
      : undefined;

    const mcpV2 = granted.includes("sessions:read") || granted.includes("mcp:probe")
      ? {
        servers(input?: { cwd?: string; id?: string; sessionId?: string }): Promise<unknown> {
          requireGrant(granted, "sessions:read", "mcp.servers");
          return bridge.call("mcp.servers", input ?? {});
        },
        test(input: { name: string; cwd?: string }): Promise<unknown> {
          requireGrant(granted, "mcp:probe", "mcp.test");
          return bridge.call("mcp.test", input);
        },
      }
      : undefined;

    const heldTaskWatches = new Map<string, { sessionId: string; taskId: string; agentId?: string; count: number }>();
    let taskWatchesDisposed = false;
    if (granted.includes("sessions:read")) {
      scope.add(() => {
        taskWatchesDisposed = true;
        for (const item of heldTaskWatches.values()) {
          const params: Record<string, unknown> = { id: item.sessionId, taskId: item.taskId };
          if (item.agentId) params.agentId = item.agentId;
          for (let i = 0; i < item.count; i += 1) {
            void bridge.call("tasks.unwatch", params).catch(() => {});
          }
        }
        heldTaskWatches.clear();
      });
    }

    const tasksV2 = granted.includes("sessions:read") || granted.includes("sessions:abort")
      ? {
        list(input: { id: string; status?: string }): Promise<unknown> {
          requireGrant(granted, "sessions:read", "tasks.list");
          return bridge.call("tasks.list", input);
        },
        async watch(
          sessionId: string,
          taskId: string,
          watchOptions?: TaskWatchOptions,
        ): Promise<TaskWatchResult> {
          requireGrant(granted, "sessions:read", "tasks.watch");
          const params: Record<string, unknown> = { id: sessionId, taskId };
          const agentId = typeof watchOptions?.agentId === "string" && watchOptions.agentId.trim()
            ? watchOptions.agentId.trim()
            : undefined;
          if (agentId) params.agentId = agentId;
          if (typeof watchOptions?.sinceOffset === "number" && Number.isFinite(watchOptions.sinceOffset)) {
            params.sinceOffset = watchOptions.sinceOffset;
          }
          if (typeof watchOptions?.tailBytes === "number" && Number.isFinite(watchOptions.tailBytes)) {
            params.tailBytes = watchOptions.tailBytes;
          }
          const result = await bridge.call<TaskWatchResult>("tasks.watch", params);
          const key = `${sessionId}\0${agentId ?? "main"}\0${taskId}`;
          if (taskWatchesDisposed) {
            const unwatchParams: Record<string, unknown> = { id: sessionId, taskId };
            if (agentId) unwatchParams.agentId = agentId;
            void bridge.call("tasks.unwatch", unwatchParams).catch(() => {});
          } else {
            const current = heldTaskWatches.get(key);
            if (current) current.count += 1;
            else heldTaskWatches.set(key, { sessionId, taskId, agentId, count: 1 });
          }
          return result;
        },
        async unwatch(
          sessionId: string,
          taskId: string,
          unwatchOptions?: TaskUnwatchOptions,
        ): Promise<TaskWatchResult> {
          requireGrant(granted, "sessions:read", "tasks.unwatch");
          const params: Record<string, unknown> = { id: sessionId, taskId };
          const agentId = typeof unwatchOptions?.agentId === "string" && unwatchOptions.agentId.trim()
            ? unwatchOptions.agentId.trim()
            : undefined;
          if (agentId) params.agentId = agentId;
          const result = await bridge.call<TaskWatchResult>("tasks.unwatch", params);
          const key = `${sessionId}\0${agentId ?? "main"}\0${taskId}`;
          const current = heldTaskWatches.get(key);
          if (current) {
            if (current.count <= 1) heldTaskWatches.delete(key);
            else current.count -= 1;
          }
          return result;
        },
        stop(input: { id: string; taskId: string; agentId?: string }): Promise<unknown> {
          requireGrant(granted, "sessions:abort", "tasks.stop");
          return bridge.call("tasks.stop", input);
        },
      }
      : undefined;

    const browserV2 = granted.includes("browser:view") ? createBrowserApi(id, granted, scope) : undefined;
    const instanceId = options.instanceId ?? globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const plannerV2 = granted.includes("planner:run") ? createPlannerApi(bridge, options.activeSession) : undefined;
    const handoffV2 = granted.includes("handoff")
      ? {
        async preview(input: HandoffInput): Promise<HandoffPreview> {
          return bridge.call<HandoffPreview>("handoff.preview", input);
        },
        async commit(input: HandoffInput): Promise<HandoffResult> {
          return bridge.call<HandoffResult>("handoff.commit", input);
        },
      }
      : undefined;
    const commandsV2 = granted.includes("commands") ? createCommandsApi(id, bridge) : undefined;
    const attachmentsV2 = granted.includes("attachments")
      ? {
        async pick(): Promise<{ files: AttachmentPick[]; batch: string }> {
          const input = document.createElement("input");
          input.type = "file";
          input.multiple = true;
          try {
            const selected = new Promise<File[]>(resolve => {
              input.addEventListener("change", () => resolve(Array.from(input.files ?? [])), { once: true });
              input.addEventListener("cancel", () => resolve([]), { once: true });
            });
            input.click();
            const files = await selected;
            return files.length ? await attachmentsV2!.stage(files) : { files: [], batch: "" };
          } finally {
            input.remove();
          }
        },
        /**
         * Stages files the user dropped. A renderer only holds the File object,
         * so the bytes go to the core, which writes them under its own staging
         * root and returns the paths `send` accepts. The batch is removed with
         * the send; a caller that stages and never sends leaves it to the TTL
         * sweep.
         */
        async stage(files: ArrayLike<File>): Promise<{ files: AttachmentPick[]; batch: string }> {
          const list = Array.from(files ?? []);
          if (!list.length) throw new PluginError(400, "PLUGIN_ATTACHMENT_EMPTY", "没有选择附件");
          const payload = [];
          for (const file of list) {
            if (!(file instanceof Blob)) throw new PluginError(400, "PLUGIN_ATTACHMENT_INVALID", "只能暂存拖入的文件");
            payload.push({ name: file.name, data: await bytesToBase64(new Uint8Array(await file.arrayBuffer())) });
          }
          return bridge.call<{ files: AttachmentPick[]; batch: string }>("attachments.stage", { files: payload });
        },
        release(batch: string): Promise<{ released: boolean }> {
          return bridge.call("attachments.release", { batch });
        },
        /**
         * The whole drop interaction a plugin's own surface needs: refuse the
         * browser default so the web view does not open the file, read the
         * dropped File objects and stage them. Called from a `drop` listener; a
         * drop with no files is refused locally instead of staging nothing.
         */
        async stageFromDrop(event: DragEvent): Promise<{ files: AttachmentPick[]; batch: string }> {
          event.preventDefault();
          if (!event.dataTransfer?.files?.length) {
            throw new PluginError(400, "PLUGIN_ATTACHMENT_EMPTY", "没有可暂存的拖入文件");
          }
          return attachmentsV2!.stage(event.dataTransfer.files);
        },
        async send(input: { id: string; text: string; paths: string[]; mode?: "normal" | "plan" | "tower" | "inherit"; batch?: string }) {
          return bridge.call("attachments.send", input);
        },
      }
      : undefined;
    const modelsV2 = granted.includes("models:read")
      ? {
        async list() {
          const page = await bridge.call<{ items: Array<{ id: string; name: string }> }>("models.list");
          return page?.items ?? [];
        },
      }
      : undefined;

    function createBrowserApi(pluginId: string, grants: string[], owner: Scope) {
      return {
        async open(viewId: string, url: string): Promise<BrowserView> {
          assertInstanceLive(instance);
          requireGrant(grants, "browser:view", "browser.open");
          const host = options.browserHost;
          if (!host) throw new PluginError(409, "PLUGIN_BROWSER_UNAVAILABLE", "当前宿主没有网页视图");
          if (!/^[A-Za-z0-9_-]{1,64}$/.test(viewId)) {
            throw new PluginError(400, "PLUGIN_BROWSER_VIEW", "viewId 只允许字母、数字、下划线和连字符");
          }
          const created = await bridge.call<{ viewId: string; url: string }>("browser.open", { viewId, url, instanceId });
          let closeView: void | (() => Promise<void>);
          try {
            closeView = await host.open(pluginId, created.viewId, created.url);
          } catch (error) {
            await bridge.call("browser.close", { viewId: created.viewId, instanceId }).catch(() => {});
            await host.close(pluginId, created.viewId).catch(() => {});
            throw error;
          }
          const closeHostView = () => (closeView ? closeView() : host.close(pluginId, created.viewId)).catch(() => {});
          if (!isInstanceLive(instance)) {
            await closeHostView();
            throw pluginDisabledError();
          }
          let closed = false;
          let currentUrl = created.url;
          const navListeners = new Set<(url: string) => void>();
          const navDisposers = new Set<() => void>();
          const unlistenNav = host.onNavigate?.(pluginId, created.viewId, nextUrl => {
            if (closed || !isInstanceLive(instance) || typeof nextUrl !== "string" || !nextUrl) return;
            currentUrl = nextUrl;
            for (const listener of [...navListeners]) {
              try {
                listener(nextUrl);
              } catch (error) {
                reportFailure(pluginId, error, "PLUGIN_BROWSER_NAVIGATE", "浏览器导航监听错误", {
                  origin: activationOrigin,
                });
              }
            }
          });
          const release = () => {
            if (closed) return;
            closed = true;
            owner.remove(release);
            for (const dispose of [...navDisposers]) dispose();
            navListeners.clear();
            try { unlistenNav?.(); } catch {}
            void closeHostView();
          };
          owner.add(release);
          const requireView = () => {
            assertInstanceLive(instance);
            if (closed) throw browserViewClosedError();
          };
          return {
            id: created.viewId,
            get url() { return currentUrl; },
            async navigate(next: string) {
              requireView();
              const result = await bridge.call<{ url: string }>("browser.navigate", { viewId: created.viewId, url: next, instanceId });
              requireView();
              await host.navigate(pluginId, created.viewId, result.url);
              currentUrl = result.url;
            },
            async back() {
              requireView();
              await bridge.call("browser.back", { viewId: created.viewId, instanceId });
              requireView();
              return host.history(pluginId, created.viewId, "back");
            },
            async forward() {
              requireView();
              await bridge.call("browser.forward", { viewId: created.viewId, instanceId });
              requireView();
              return host.history(pluginId, created.viewId, "forward");
            },
            async reload() {
              requireView();
              await bridge.call("browser.reload", { viewId: created.viewId, instanceId });
              requireView();
              await host.history(pluginId, created.viewId, "reload");
            },
            async openExternal() {
              requireView();
              await bridge.call("browser.openExternal", { viewId: created.viewId, instanceId });
              requireView();
              await host.external(pluginId, created.viewId);
            },
            async setBounds(bounds) {
              requireView();
              const visible = bounds.visible && bounds.width > 0 && bounds.height > 0;
              await bridge.call("browser.bounds", { viewId: created.viewId, ...bounds, instanceId, visible });
              requireView();
              await host.bounds(pluginId, created.viewId, { ...bounds, visible });
            },
            async show(bounds) {
              requireView();
              const visible = bounds.width > 0 && bounds.height > 0;
              await bridge.call("browser.visible", { viewId: created.viewId, ...bounds, instanceId, visible });
              requireView();
              await host.bounds(pluginId, created.viewId, { ...bounds, visible });
            },
            async hide() {
              requireView();
              await bridge.call("browser.visible", { viewId: created.viewId, visible: false, instanceId });
              requireView();
              await host.bounds(pluginId, created.viewId, { x: 0, y: 0, width: 0, height: 0, visible: false });
            },
            async extract() {
              requireView();
              await bridge.call("browser.extract", { viewId: created.viewId, instanceId });
              requireView();
              return host.extract(pluginId, created.viewId);
            },
            /**
             * Runs a site adapter against this view. The plugin supplies the
             * function body and its arguments; the core authorizes the view and
             * the host executes it in the page, returning a bounded JSON value.
             */
            async adapter<T = unknown>(source: string, args?: unknown): Promise<T> {
              requireView();
              requireGrant(grants, "browser:view", "browser.adapter");
              if (typeof source !== "string" || !source.trim()) {
                throw new PluginError(400, "PLUGIN_ADAPTER_REQUIRED", "站点适配器缺少函数体");
              }
              const answer = await bridge.call<{ adapter: { source: string; args: unknown } }>("browser.adapter", {
                viewId: created.viewId,
                instanceId,
                adapter: { source, args: args ?? null },
              });
              requireView();
              return host.adapter(pluginId, created.viewId, answer.adapter) as Promise<T>;
            },
            onNavigate(listener: (url: string) => void) {
              if (closed || !isInstanceLive(instance)) return { dispose() {} };
              navListeners.add(listener);
              const dispose = () => {
                if (!navListeners.delete(listener)) return;
                navDisposers.delete(dispose);
                owner.remove(dispose);
              };
              navDisposers.add(dispose);
              owner.add(dispose);
              return { dispose };
            },
            async close() {
              if (closed) return;
              requireView();
              await bridge.call("browser.close", { viewId: created.viewId, instanceId });
              release();
            },
          };
        },
      };
    }

    function createPlannerApi(call: typeof bridge, activeSession?: () => string) {
      const map = <T>(thread: T) => thread;
      return {
        async threads() {
          const page = await call.call<{ items: PlannerThread[] }>("planner.threads");
          return page?.items ?? [];
        },
        async models() {
          const page = await call.call<{ items: Array<{ id: string; name: string; providerId?: string; support_efforts?: string[] }> }>("planner.models");
          return page?.items ?? [];
        },
        async create(input: { title?: string; model: string; preset?: string; sourceSessionId?: string; options?: PlannerOptions }) {
          return map(await call.call<PlannerThread>("planner.create", input));
        },
        async get(threadId: string) {
          return call.call<PlannerThread>("planner.get", { id: threadId });
        },
        async configure(threadId: string, input: { model: string; preset?: string; options?: PlannerOptions }) {
          return call.call<PlannerThread>("planner.configure", { id: threadId, ...input });
        },
        async rename(threadId: string, title: string) {
          return call.call<PlannerThread>("planner.rename", { id: threadId, title });
        },
        async send(threadId: string, text: string, sourceSessionId?: string, revision?: number) {
          const resolved = sourceSessionId ?? (activeSession?.() || undefined);
          return call.call<PlannerThread>("planner.send", { id: threadId, text, sourceSessionId: resolved, ...(revision === undefined ? {} : { revision }) });
        },
        async retry(threadId: string, revision: number) {
          return call.call<PlannerThread>("planner.retry", { id: threadId, revision });
        },
        async stop(threadId: string) {
          return call.call<PlannerThread>("planner.stop", { id: threadId });
        },
        async approve(threadId: string, approvalId: string, allow: boolean) {
          return call.call<PlannerThread>("planner.approve", { id: threadId, approvalId, allow });
        },
        async remove(threadId: string) {
          return call.call("planner.delete", { id: threadId });
        },
      };
    }

    function createCommandsApi(pluginId: string, call: typeof bridge) {
      return {
        async register(name: string, input?: { title?: string; run?: (args: unknown) => unknown }): Promise<CommandInfo> {
          const assertLive = () => {
            if (!isInstanceLive(instance)) throw new PluginError(409, "PLUGIN_DISABLED", "插件已停用");
          };
          assertLive();
          const registered = await call.call<CommandInfo>("commands.register", { name, title: input?.title });
          assertLive();
          await options.commandHost?.register(pluginId, registered.name, token);
          assertLive();
          const key = `${pluginId}:${registered.name}`;
          const localEntry = { ownerId: pluginId, command: registered.name, title: registered.title ?? input?.title };
          localCommands.set(key, localEntry);
          scope.add(() => {
            if (localCommands.get(key) === localEntry) localCommands.delete(key);
          });
          const handler = input?.run;
          if (typeof handler === "function") {
            // Re-registering a command lets a plugin replace its own callback.
            // The cleanup checks identity, so the old registration releasing
            // cannot delete a callback that replaced it.
            handlers.set(key, handler);
            scope.add(() => {
              if (handlers.get(key) === handler) handlers.delete(key);
            });
          }
          return registered;
        },
        async unregister(name: string): Promise<boolean> {
          const canonicalName = name.trim();
          const key = `${pluginId}:${canonicalName}`;
          const registration = localCommands.get(key);
          const replaced = () => currentGeneration.has(pluginId) && currentGeneration.get(pluginId) !== instance.generation;
          if (replaced()) return false;
          const result = await call.call<{ removed: boolean }>("commands.unregister", { name });
          const current = localCommands.get(key);
          if (replaced() || (current && current !== registration)) return Boolean(result?.removed);
          handlers.delete(key);
          localCommands.delete(key);
          await options.commandHost?.unregister(pluginId, canonicalName, token);
          return Boolean(result?.removed);
        },
        async list(): Promise<CommandInfo[]> {
          const page = await call.call<{ items: CommandInfo[] }>("commands.list");
          return page?.items ?? [];
        },
        async invoke(name: string, args?: unknown) {
          if (options.commandHost) return options.commandHost.invoke(pluginId, name, args ?? null, token);
          // The core decides who owns the command, whether that owner is running
          // and whether this caller may reach it. Only then is a body looked up,
          // and only in the owner's own scope: a local handler missing there is a
          // truthful failure, never a fabricated success.
          const target = await call.call<{ command: string; ownerId: string; owner: string; title?: string; args?: unknown }>(
            "commands.invoke",
            { command: name, args: args ?? null },
          );
          return invokeLocal(target);
        },
      };
    }

    const kit = createUIKit({
      document: resolveDoc() ?? undefined,
      theme,
      onDispose: cleanup => scope.add(cleanup),
      mountOverlay: (overlay, meta) => mountPluginOverlay(id, granted, ownedContainers, overlay, meta),
      onCallbackError: (error, info) => {
        reportFailure(id, error, "PLUGIN_UI_CALLBACK_FAILED", `UI 组件 ${info.component}.${info.callback} 回调异常`, {
          origin: activationOrigin,
        });
      },
    });

    function runMountRender(
      mountLabel: string,
      targetContainer: HTMLElement,
      render: (element: HTMLElement) => Cleanup | void,
      onCleanup: (cleanup: Cleanup | void) => void,
      onRelease: () => void,
      mountLifecycle?: {
        isPendingInitial?: () => boolean;
        onSettled?: () => void;
        onFirstDeferredFailure?: (tagged: Error) => boolean;
      },
    ): void {
      const activationEntry = instance.activatingEntry;
      const captureActivation =
        activationEntry
        && activating.get(id) === activationEntry
        && !activationEntry.cancelled
        && !activationEntry.failed
        && !instance.disposed
          ? activationEntry
          : null;
      let mountDisposed = false;
      let cancelTimeout: (() => void) | null = null;
      let onMountDisposed: (() => void) | null = null;
      const clearMountTimeout = () => {
        if (!cancelTimeout) return;
        const cancel = cancelTimeout;
        cancelTimeout = null;
        cancel();
      };
      const markMountDisposed = () => {
        if (mountDisposed) return;
        mountDisposed = true;
        clearMountTimeout();
        onMountDisposed?.();
        onMountDisposed = null;
      };
      onCleanup(markMountDisposed);
      const isMountLive = () => !mountDisposed && !instance.disposed;
      try {
        const rendered = render(targetContainer);
        if (isPromiseLike<Cleanup | void>(rendered)) {
          const rawPromise = Promise.resolve(rendered);
          if (!isMountLive()) {
            rawPromise.then(
              lateCleanup => disposeCleanupResult(lateCleanup),
              () => {},
            );
            return;
          }
          const isDeferredInitial = Boolean(!captureActivation && mountLifecycle?.isPendingInitial?.());
          let settledCleanup = false;
          let timedOut = false;
          let deferredCleanup: { value: Cleanup | void } | null = null;
          if (isDeferredInitial) {
            rawPromise.then(
              lateCleanup => {
                if (timedOut || !isMountLive()) {
                  if (!settledCleanup) {
                    settledCleanup = true;
                    disposeCleanupResult(lateCleanup);
                  }
                } else {
                  deferredCleanup = { value: lateCleanup };
                }
              },
              () => {},
            );
          }
          const mountPromise = isDeferredInitial
            ? withActivationTimeout(
                rawPromise,
                `插件 ${id} 首次挂载 ${mountLabel} 超过 ${activationTimeoutMs}ms 未完成`,
                cancel => {
                  if (mountDisposed) {
                    cancel();
                  } else {
                    cancelTimeout = cancel;
                  }
                },
              )
            : rawPromise;
          let settlePendingMount: (() => void) | null = null;
          let failPendingMount: ((reason: unknown) => void) | null = null;
          if (captureActivation) {
            let resolvePendingMount!: () => void;
            let rejectPendingMount!: (reason?: unknown) => void;
            let pendingMountSettled = false;
            const mountSettledPromise = new Promise<void>((resolve, reject) => {
              resolvePendingMount = resolve;
              rejectPendingMount = reject;
            });
            void mountSettledPromise.catch(() => {});
            settlePendingMount = () => {
              if (pendingMountSettled) return;
              pendingMountSettled = true;
              onMountDisposed = null;
              captureActivation.pendingMounts.delete(mountSettledPromise);
              resolvePendingMount();
            };
            failPendingMount = (reason: unknown) => {
              if (pendingMountSettled) return;
              pendingMountSettled = true;
              onMountDisposed = null;
              captureActivation.pendingMounts.delete(mountSettledPromise);
              rejectPendingMount(reason);
            };
            captureActivation.pendingMounts.add(mountSettledPromise);
            onMountDisposed = () => {
              settlePendingMount?.();
            };
          }
          const mountTask = mountPromise.then(
            cleanup => {
              cancelTimeout = null;
              deferredCleanup = null;
              if (settledCleanup) {
                settlePendingMount?.();
                return;
              }
              settledCleanup = true;
              if (!isMountLive()) {
                disposeCleanupResult(cleanup);
                settlePendingMount?.();
                return;
              }
              onCleanup(cleanup);
              mountLifecycle?.onSettled?.();
              settlePendingMount?.();
            },
            error => {
              cancelTimeout = null;
              if ((error as { code?: unknown } | null)?.code === "PLUGIN_ACTIVATION_TIMEOUT") {
                timedOut = true;
                if (deferredCleanup && !settledCleanup) {
                  settledCleanup = true;
                  disposeCleanupResult(deferredCleanup.value);
                  deferredCleanup = null;
                }
              }
              if (mountDisposed || instance.disposed) {
                settlePendingMount?.();
                return;
              }
              const tagged = tagErrorWithCode(error, "PLUGIN_MOUNT_FAILED", `挂载 ${mountLabel} 失败`);
              const deferredFatal = mountLifecycle?.onFirstDeferredFailure?.(tagged) ?? false;
              const isCaptureActive = Boolean(
                captureActivation
                && activating.get(id) === captureActivation
                && !captureActivation.cancelled
                && !captureActivation.failed
                && !instance.disposed,
              );
              if (isCaptureActive && captureActivation) {
                if (!captureActivation.mountFailure) {
                  captureActivation.mountFailure = tagged;
                }
                failPendingMount?.(tagged);
              }
              markMountDisposed();
              onRelease();
              if (isCaptureActive) {
                return;
              }
              if (isInstanceLive(instance)) {
                reportFailure(id, tagged, "PLUGIN_MOUNT_FAILED", `挂载 ${mountLabel} 失败`, {
                  fatal: deferredFatal,
                  origin: activationOrigin,
                });
              } else if (typeof console !== "undefined") {
                console.warn(`[plugin:${id}] stale async mount rejection ignored`, mountLabel, error);
              }
            },
          );
          void mountTask.catch(() => {});
          return;
        }
        if (!isMountLive()) {
          disposeCleanupResult(rendered);
          return;
        }
        onCleanup(rendered);
        mountLifecycle?.onSettled?.();
      } catch (error) {
        clearMountTimeout();
        if (mountDisposed || instance.disposed) {
          return;
        }
        const tagged = tagErrorWithCode(error, "PLUGIN_MOUNT_FAILED", `挂载 ${mountLabel} 失败`);
        const deferredFatal = mountLifecycle?.onFirstDeferredFailure?.(tagged) ?? false;
        markMountDisposed();
        onRelease();
        if (
          captureActivation
          && activating.get(id) === captureActivation
          && !captureActivation.cancelled
          && !captureActivation.failed
          && !instance.disposed
        ) {
          if (!captureActivation.mountFailure) {
            captureActivation.mountFailure = tagged;
          }
          captureActivation.deferredErrors.push({
            rawError: error,
            error: tagged,
            code: "PLUGIN_MOUNT_FAILED",
            message: `挂载 ${mountLabel} 失败`,
          });
        } else if (isInstanceLive(instance)) {
          reportFailure(id, tagged, "PLUGIN_MOUNT_FAILED", `挂载 ${mountLabel} 失败`, {
            fatal: deferredFatal,
            origin: activationOrigin,
          });
          if (error && typeof error === "object") {
            markErrorReported(error, deferredFatal);
          }
        }
        throw error;
      }
    }

    function mountSettingsSlotInternal(
      section: SettingsSlotSection,
      render: (element: HTMLElement) => Cleanup | void,
    ): Disposable {
      if (!isInstanceLive(instance)) return { dispose() {} };
      if (!slots.includes("settings-slot")) {
        throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有挂载 settings-slot 的能力");
      }
      if (!SETTINGS_SLOT_SECTIONS.has(section)) {
        throw new PluginError(400, "PLUGIN_SETTINGS_SLOT_INVALID", `不支持的设置分区 ${String(section)}`);
      }
      if (options.settingsSlotHost) {
        const slotToken = Symbol(`settings-slot:${section}`);
        const activationEntry = instance.activatingEntry;
        const isActivationInFlight = () => Boolean(
          activationEntry
          && activating.get(id) === activationEntry
          && !activationEntry.cancelled
          && !activationEntry.failed
          && !instance.disposed,
        );
        let awaitingFirstMount = isActivationInFlight();
        let handleRef: Disposable | null = null;
        let activeMountRelease: (() => void) | null = null;
        const settleSlotToken = () => {
          if (instance.pendingInitialMounts.delete(slotToken)) {
            void flushPendingReady(instance);
          }
        };
        const handle = options.settingsSlotHost.mount(id, section, el => {
          activeMountRelease?.();
          activeMountRelease = null;
          if (awaitingFirstMount && isActivationInFlight()) {
            instance.pendingInitialMounts.add(slotToken);
          }
          ensureDocumentKitStyles(el.ownerDocument ?? resolveDoc());
          ownedContainers.add(el);
          const childScope = new Scope();
          let released = false;
          const release = () => {
            if (released) return;
            released = true;
            if (activeMountRelease === release) {
              activeMountRelease = null;
            }
            ownedContainers.delete(el);
            childScope.dispose();
          };
          activeMountRelease = release;
          runMountRender(
            `settings-slot:${section}`,
            el,
            render,
            cleanup => childScope.add(cleanup),
            () => {
              release();
              handleRef?.dispose();
            },
            {
              isPendingInitial: () => awaitingFirstMount || instance.pendingInitialMounts.has(slotToken),
              onSettled: () => {
                awaitingFirstMount = false;
                settleSlotToken();
              },
              onFirstDeferredFailure: () => {
                const wasPending = awaitingFirstMount || instance.pendingInitialMounts.has(slotToken);
                awaitingFirstMount = false;
                instance.pendingInitialMounts.delete(slotToken);
                if (wasPending) {
                  instance.readyPending = false;
                  clearReadyRetryTimer(instance);
                  return true;
                }
                return false;
              },
            },
          );
          return release;
        });
        const releaseWrapped = scopedRelease(scope, () => {
          awaitingFirstMount = false;
          activeMountRelease?.();
          activeMountRelease = null;
          handle.dispose();
          settleSlotToken();
        });
        const wrappedHandle: Disposable = { dispose: releaseWrapped };
        handleRef = wrappedHandle;
        scope.add(releaseWrapped);
        return wrappedHandle;
      }

      const settingsSlotProvider = options.slots?.["settings-slot"];
      const doc = resolveDoc();
      let containerParent: SlotElement | Element | null = null;
      let anchor: Element | null = null;
      let isFallback = false;

      if (typeof settingsSlotProvider === "function") {
        containerParent = settingsSlotProvider() ?? null;
        if (!containerParent) {
          return { dispose: () => {} };
        }
      } else if (settingsSlotProvider && typeof settingsSlotProvider === "object") {
        containerParent = settingsSlotProvider as unknown as SlotElement;
      } else if (settingsSlotProvider === undefined && doc) {
        const fallbackCandidate = (options.slots?.settings?.() as Element | null) ?? null;
        const resolved = resolveSettingsSlotTarget(doc, section, fallbackCandidate);
        if (resolved) {
          containerParent = resolved.container;
          anchor = resolved.anchor ?? null;
          isFallback = resolved.fallback;
        }
      }

      if (!containerParent) {
        return { dispose: () => {} };
      }

      const ownerDoc = (containerParent as { ownerDocument?: Document }).ownerDocument ?? doc;
      if (!ownerDoc) {
        return { dispose: () => {} };
      }

      ensureDocumentKitStyles(ownerDoc);
      const container = ownerDoc.createElement("div");
      container.className = isFallback
        ? "ekdp-slot ekdp-slot-settings-slot ekdp-slot-settings-fallback"
        : "ekdp-slot ekdp-slot-settings-slot";
      container.dataset.ekdpPlugin = id;
      container.dataset.ekdpSettingsSlot = section;
      container.dataset.ekdpSlotFallback = String(isFallback);
      if (anchor && typeof (anchor as HTMLElement).after === "function") {
        (anchor as HTMLElement).after(container);
      } else {
        (containerParent as SlotElement).append(container);
      }

      ownedContainers.add(container);
      const childScope = new Scope();
      const release = scopedRelease(scope, () => {
        ownedContainers.delete(container);
        childScope.dispose();
        container.remove();
      });
      scope.add(release);
      runMountRender(
        `settings-slot:${section}`,
        container,
        render,
        cleanup => childScope.add(cleanup),
        release,
      );
      return { dispose: release };
    }

    const canNetDownload = granted.some(name => name.startsWith("net:")) && granted.includes("storage:blob");
    const blobsApi = granted.includes("storage:blob")
      ? {
        put(input: { name: string; contentType: string; dataBase64: string }, callOptions?: BridgeCallOptions): Promise<PluginBlobMeta> {
          return bridge.call<PluginBlobMeta>("storage.blob.put", input, callOptions);
        },
        get(blobId: string, callOptions?: BridgeCallOptions): Promise<PluginBlobData> {
          return bridge.call<PluginBlobData>("storage.blob.get", { id: blobId }, callOptions);
        },
        delete(blobId: string, callOptions?: BridgeCallOptions): Promise<{ deleted: boolean }> {
          return bridge.call<{ deleted: boolean }>("storage.blob.delete", { id: blobId }, callOptions);
        },
        list(prefix = "", callOptions?: BridgeCallOptions): Promise<PluginBlobListResult> {
          return bridge.call<PluginBlobListResult>("storage.blob.list", { prefix }, callOptions);
        },
        importZip(input: { dataBase64: string; prefix?: string }, callOptions?: BridgeCallOptions): Promise<{ items: PluginBlobMeta[]; totalBytes: number; quotaBytes: number }> {
          return bridge.call<{ items: PluginBlobMeta[]; totalBytes: number; quotaBytes: number }>("storage.blob.importZip", input, callOptions);
        },
      }
      : undefined;

    const normalizePluginAssetPath = (rawPath: string): string => {
      const cleaned = typeof rawPath === "string" ? rawPath.trim() : "";
      if (
        !cleaned
        || !cleaned.startsWith("assets/")
        || cleaned.includes("\\")
        || cleaned.includes("..")
        || cleaned.includes("?")
        || cleaned.includes("#")
        || cleaned.includes("://")
        || /[\u0000-\u001f]/.test(cleaned)
      ) {
        throw new PluginError(400, "PLUGIN_ASSET_INVALID_PATH", "插件静态资源路径必须位于 assets/ 目录内");
      }
      const segments = cleaned.split("/");
      if (segments.some(seg => !seg || seg === "." || seg === "..")) {
        throw new PluginError(400, "PLUGIN_ASSET_INVALID_PATH", "插件静态资源路径无效");
      }
      return cleaned;
    };
    const encodeUtf8Base64 = (text: string): string => {
      const bytes = new TextEncoder().encode(text);
      let binary = "";
      for (let i = 0; i < bytes.length; i += 1) {
        binary += String.fromCharCode(bytes[i]!);
      }
      return btoa(binary);
    };
    const assetsApi = options.readAsset
      ? {
        async readText(assetPath: string, callOptions?: BridgeCallOptions): Promise<string> {
          assertInstanceLive(instance);
          const normalized = normalizePluginAssetPath(assetPath);
          const loaded = await withInstanceSignal(
            instance,
            callOptions?.signal,
            signal => options.readAsset!(id, normalized, { ...callOptions, signal }),
          );
          if (loaded?.encoding === "base64") {
            throw new PluginError(415, "PLUGIN_ASSET_BINARY", "该资源为二进制文件，请使用 readDataURL 读取");
          }
          return typeof loaded?.source === "string" ? loaded.source : "";
        },
        async readDataURL(assetPath: string, mimeType: string, callOptions?: BridgeCallOptions): Promise<string> {
          assertInstanceLive(instance);
          const normalized = normalizePluginAssetPath(assetPath);
          const mime = typeof mimeType === "string" ? mimeType.trim() : "";
          if (!PLUGIN_ASSET_MIME_TYPE.test(mime)) {
            throw new PluginError(400, "PLUGIN_ASSET_INVALID_MIME", "MIME 类型无效");
          }
          const loaded = await withInstanceSignal(
            instance,
            callOptions?.signal,
            signal => options.readAsset!(id, normalized, { ...callOptions, signal }),
          );
          const source = typeof loaded?.source === "string" ? loaded.source : "";
          const base64 = loaded?.encoding === "base64" ? source : encodeUtf8Base64(source);
          return `data:${mime};base64,${base64}`;
        },
      }
      : undefined;

    const hudActions = granted.includes("ui:hud") && options.windowHost
      ? {
        ...(options.windowHost.openHud
          ? {
            async openHud() {
              await bridge.call("ui.hud");
              await options.windowHost!.openHud!(id);
            },
            async closeHud() {
              await bridge.call("ui.hud");
              await options.windowHost!.closeHud?.(id);
            },
          }
          : {}),
        ...(options.windowHost.setAlwaysOnTop
          ? {
            async setAlwaysOnTop(pinned: boolean) {
              await bridge.call("ui.hud");
              return await options.windowHost!.setAlwaysOnTop!(Boolean(pinned));
            },
          }
          : {}),
        ...(options.windowHost.getAlwaysOnTop
          ? {
            async getAlwaysOnTop() {
              await bridge.call("ui.hud");
              return await options.windowHost!.getAlwaysOnTop!();
            },
          }
          : {}),
        ...(options.windowHost.resizeHud
          ? {
            async resizeHud(height: number, resizeOptions?: ResizeHudOptions) {
              await bridge.call("ui.hud");
              return options.windowHost!.resizeHud!(height, resizeOptions);
            },
          }
          : {}),
      }
      : {};
    const builtContext: PluginContext = {
      plugin: identity,
      host,
      redact: createRedactor(),
      core: {
        async request<T = unknown>(action: string, params?: unknown, callOptions?: BridgeCallOptions): Promise<T> {
          const value = await bridge.call<T>(action, params, callOptions);
          if (action === "events.poll") {
            const page = value as { reset?: boolean; events?: Array<{ scope: string }> } | null;
            if (page?.reset) reads.clear();
            for (const event of page?.events ?? []) reads.invalidate(event.scope);
          }
          return value;
        },
      },
      // The host's own idea of the focused session. It is an id, not a stream and
      // not a transcript: a sidebar panel needs to know which session's counters
      // to read, and reading those still goes through metrics:read.
      activeSessionId: () => options.activeSession?.() || "",
      events: {
        on(name, listener) {
          if (!isInstanceLive(instance)) return { dispose() {} };
          // The same scope-to-capability table the core applies decides this
          // locally, so a planner-only plugin can subscribe to its own thread
          // stream without holding sessions:read, and a plugin with neither still
          // fails here rather than on the wire.
          if (!eventScopeGranted(granted, name)) {
            throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", `插件没有订阅 ${name} 事件的能力`);
          }
          return pump.subscribe(id, token, bridge, name, listener, scope, activationOrigin, event => eventScopeGranted(granted, event));
        },
      },
      ui: {
        mount(slot: SlotName, render: (element: HTMLElement) => Cleanup | void, mountOptions?: SettingsSlotMountOptions) {
          if (!isInstanceLive(instance)) return { dispose() {} };
          if (slot === "settings-slot") {
            return mountSettingsSlotInternal(mountOptions?.section ?? "general", render);
          }
          if (!slots.includes(slot)) {
            throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", `插件没有挂载 ${slot} 的能力`);
          }
          if (slot === "composer-toolbar" || slot === "provider-form" || slot === "account-menu") {
            const resolveAnchor = (): SlotElement | null => {
              const slotProvider = options.slots?.[slot];
              if (typeof slotProvider === "function") {
                return slotProvider() ?? null;
              }
              if (slotProvider && typeof slotProvider === "object") {
                return slotProvider as unknown as SlotElement;
              }
              if (slotProvider !== undefined) {
                return null;
              }
              const doc = resolveDoc();
              if (!doc) return null;
              if (slot === "composer-toolbar") {
                return findComposerToolbarAnchor(doc) as SlotElement | null;
              }
              if (slot === "provider-form") {
                return findProviderFormAnchor(doc) as SlotElement | null;
              }
              return (doc.querySelector?.(".user-menu") ?? null) as SlotElement | null;
            };
            const slotToken = Symbol(`dynamic-slot:${slot}`);
            const activationEntry = instance.activatingEntry;
            const isActivationInFlight = () => Boolean(
              activationEntry
              && activating.get(id) === activationEntry
              && !activationEntry.cancelled
              && !activationEntry.failed
              && !instance.disposed,
            );
            let awaitingFirstMount = isActivationInFlight();
            const settleSlotToken = () => {
              if (instance.pendingInitialMounts.delete(slotToken)) {
                void flushPendingReady(instance);
              }
            };
            let mountedAnchor: SlotElement | null = null;
            let container: HTMLElement | null = null;
            let childScope: Scope | null = null;
            let disposed = false;

            const unmountCurrent = () => {
              if (container) ownedContainers.delete(container);
              childScope?.dispose();
              childScope = null;
              container?.remove();
              container = null;
              mountedAnchor = null;
            };

            const release = () => {
              if (disposed) return;
              disposed = true;
              scope.remove(release);
              awaitingFirstMount = false;
              dynamicSlotMounts.delete(record);
              unmountCurrent();
              settleSlotToken();
            };

            const sync = () => {
              if (disposed) return;
              const anchor = resolveAnchor();
              if (!anchor) {
                unmountCurrent();
                return;
              }
              const stillConnected = container
                ? (typeof container.isConnected === "boolean" ? container.isConnected : true)
                : false;
              if (container && stillConnected && mountedAnchor === anchor) {
                return;
              }
              if (awaitingFirstMount && isActivationInFlight()) {
                instance.pendingInitialMounts.add(slotToken);
              }
              unmountCurrent();
              ensureDocumentKitStyles((anchor as unknown as HTMLElement).ownerDocument ?? resolveDoc());
              const nextContainer = anchor.ownerDocument.createElement("div");
              nextContainer.className = `ekdp-slot ekdp-slot-${slot}`;
              nextContainer.dataset.ekdpPlugin = id;
              anchor.append(nextContainer);
              ownedContainers.add(nextContainer);
              const nextScope = new Scope();
              container = nextContainer;
              mountedAnchor = anchor;
              childScope = nextScope;
              runMountRender(
                slot,
                nextContainer,
                render,
                cleanup => nextScope.add(cleanup),
                release,
                {
                  isPendingInitial: () => awaitingFirstMount || instance.pendingInitialMounts.has(slotToken),
                  onSettled: () => {
                    awaitingFirstMount = false;
                    settleSlotToken();
                  },
                  onFirstDeferredFailure: () => {
                    const wasPending = awaitingFirstMount || instance.pendingInitialMounts.has(slotToken);
                    awaitingFirstMount = false;
                    instance.pendingInitialMounts.delete(slotToken);
                    if (wasPending) {
                      instance.readyPending = false;
                      clearReadyRetryTimer(instance);
                      return true;
                    }
                    return false;
                  },
                },
              );
            };

            const record = { slot, sync, dispose: release };
            dynamicSlotMounts.add(record);
            scope.add(release);
            sync();
            return { dispose: release };
          }
          let element: SlotElement | null = null;
          if (slot === "floating") {
            element = acquireFloatingLayer() as unknown as SlotElement | null;
          } else {
            element = options.slots[slot]?.() ?? null;
          }
          if (!element) {
            return { dispose: () => {} };
          }
          const container = element.ownerDocument.createElement("div");
          container.className = `ekdp-slot ekdp-slot-${slot}`;
          container.dataset.ekdpPlugin = id;
          if (slot === "floating") {
            container.style.pointerEvents = "auto";
          }
          element.append(container);
          ownedContainers.add(container);
          const childScope = new Scope();
          // The returned handle releases this one mount, not the whole plugin: a
          // plugin that mounts twice must be able to drop one surface and keep
          // the other, and the container has to leave the DOM either way.
          const release = scopedRelease(scope, () => {
            ownedContainers.delete(container);
            childScope.dispose();
            container.remove();
            if (slot === "floating") {
              cleanupFloatingLayerIfEmpty(element);
            }
          });
          scope.add(release);
          runMountRender(slot, container, render, cleanup => childScope.add(cleanup), release);
          return { dispose: release };
        },
        mountSettingsSlot(section: SettingsSlotSection, render: (element: HTMLElement) => Cleanup | void) {
          return mountSettingsSlotInternal(section, render);
        },
        decorate(target, decorator, decoratorOptions) {
          const slot = target as DecorationTarget;
          if (!granted.includes(SLOT_CAPABILITY[slot])) {
            throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", `插件没有装饰 ${slot} 的能力`);
          }
          return hub.register(
            slot,
            (block, info) => {
              try {
                return decorator(block, info);
              } catch (error) {
                reportFailure(id, error, "PLUGIN_DECORATE_FAILED", `装饰 ${slot} 失败`, {
                  origin: activationOrigin,
                });
                throw error;
              }
            },
            scope,
            error => reportFailure(id, error, "PLUGIN_DECORATE_FAILED", `装饰 ${slot} 失败`, {
              origin: activationOrigin,
            }),
            decoratorOptions?.includeEnhanced === true,
          );
        },
        theme,
        onThemeChange: listener => subscribeTheme(scope, listener),
        kit,
        async pickDirectory(pickerOptions?: { title?: string; defaultPath?: string }): Promise<string | null> {
          if (!DIRECTORY_PICKER_CAPABILITIES.some(capability => granted.includes(capability))) {
            throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有打开目录选择器的能力");
          }
          if (!options.pickDirectory) {
            throw new PluginError(409, "PLUGIN_DIRECTORY_PICKER_UNAVAILABLE", "当前宿主没有目录选择器");
          }
          const chosen = await options.pickDirectory(pickerOptions);
          return typeof chosen === "string" && chosen.trim() ? chosen.trim() : null;
        },
        openSettings: async (tab?: string) => {
          if (!OPEN_SETTINGS_CAPABILITIES.some(capability => granted.includes(capability))) {
            throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有打开设置的能力");
          }
          if (!options.openSettings) {
            throw new PluginError(409, "PLUGIN_SETTINGS_UNAVAILABLE", "当前宿主无法直接打开设置页");
          }
          await options.openSettings(typeof tab === "string" ? tab : "");
        },
        ...hudActions,
      },
      net: {
        fetch: (url, init, callOptions) => bridge.fetch(url, init, callOptions),
        ...(canNetDownload
          ? {
            download: (url: string, init?: PluginNetDownloadInit, callOptions?: BridgeCallOptions): Promise<PluginNetDownloadResult> =>
              bridge.download(url, init, callOptions),
          }
          : {}),
      },
      sessions: sessionsV2,
      tools: toolsV2,
      mcp: mcpV2,
      tasks: tasksV2,
      browser: browserV2,
      planner: plannerV2,
      handoff: handoffV2,
      commands: commandsV2,
      attachments: attachmentsV2,
      models: modelsV2,
      entry: granted.includes("ui:entry") && options.entryHost
        ? {
          add(definition) {
            if (!isInstanceLive(instance)) return { dispose() {} };
            const key = `${id}:${definition.id}`;
            registeredEntries.set(key, definition);
            const handle = options.entryHost!.register(id, definition);
            const release = scopedRelease(scope, () => {
              if (registeredEntries.get(key) === definition) registeredEntries.delete(key);
              handle.dispose();
            });
            scope.add(release);
            return { dispose: release };
          },
        }
        : undefined,
      sidebarNav: granted.includes("ui:sidebar-nav") && options.sidebarNavHost
        ? {
          add(definition) {
            if (!isInstanceLive(instance)) return { dispose() {} };
            const key = `${id}:${definition.id}`;
            registeredSidebarNavs.set(key, definition);
            const handle = options.sidebarNavHost!.register(id, definition);
            const release = scopedRelease(scope, () => {
              if (registeredSidebarNavs.get(key) === definition) registeredSidebarNavs.delete(key);
              handle.dispose();
            });
            scope.add(release);
            return { dispose: release };
          },
        }
        : undefined,
      mainArea: granted.includes("ui:main-area") && options.mainAreaHost
        ? {
          mount(definition) {
            if (!isInstanceLive(instance)) return { dispose() {}, setWidth() {}, width: () => 0 };
            let activeMountRelease: (() => void) | null = null;
            let rawHandle: MainAreaHandle | null = null;
            let released = false;
            const wrapped = {
              ...definition,
              render(el: HTMLElement) {
                activeMountRelease?.();
                activeMountRelease = null;
                ownedContainers.add(el);
                const childScope = new Scope();
                let released = false;
                const release = () => {
                  if (released) return;
                  released = true;
                  if (activeMountRelease === release) activeMountRelease = null;
                  ownedContainers.delete(el);
                  childScope.dispose();
                };
                activeMountRelease = release;
                runMountRender(
                  "main-area",
                  el,
                  definition.render,
                  cleanup => childScope.add(cleanup),
                  release,
                );
                return release;
              },
            };
            const release = () => {
              if (released) return;
              released = true;
              scope.remove(release);
              activeMountRelease?.();
              activeMountRelease = null;
              rawHandle?.dispose();
            };
            const handle = options.mainAreaHost!.mount(id, wrapped);
            rawHandle = handle;
            if (released) handle.dispose();
            const wrappedHandle: MainAreaHandle = {
              dispose: release,
              setWidth(px: number) {
                if (!released) handle.setWidth(px);
              },
              width() {
                return released ? 0 : handle.width();
              },
            };
            scope.add(release);
            return wrappedHandle;
          },
        }
        : undefined,
      rightPanel: granted.includes("ui:right-panel") && options.rightPanelHost
        ? {
          mount(definition) {
            if (!isInstanceLive(instance)) return { dispose() {}, open() {}, close() {}, open_: false };
            let activeMountRelease: (() => void) | null = null;
            let rawHandle: RightPanelHandle | null = null;
            let released = false;
            const wrapped = {
              ...definition,
              render(el: HTMLElement) {
                activeMountRelease?.();
                activeMountRelease = null;
                ownedContainers.add(el);
                const childScope = new Scope();
                let released = false;
                const release = () => {
                  if (released) return;
                  released = true;
                  if (activeMountRelease === release) activeMountRelease = null;
                  ownedContainers.delete(el);
                  childScope.dispose();
                };
                activeMountRelease = release;
                runMountRender(
                  "right-panel",
                  el,
                  definition.render,
                  cleanup => childScope.add(cleanup),
                  release,
                );
                return release;
              },
            };
            const release = () => {
              if (released) return;
              released = true;
              scope.remove(release);
              activeMountRelease?.();
              activeMountRelease = null;
              rawHandle?.dispose();
            };
            const handle = options.rightPanelHost!.mount(id, wrapped);
            rawHandle = handle;
            if (released) handle.dispose();
            const wrappedHandle: RightPanelHandle = {
              dispose: release,
              open() {
                if (!released) handle.open();
              },
              close() {
                if (!released) handle.close();
              },
              get open_() {
                return !released && handle.open_;
              },
            };
            scope.add(release);
            return wrappedHandle;
          },
        }
        : undefined,
      window: (granted.includes("ui:right-panel") || granted.includes("ui:hud")) && options.windowHost
        ? {
          async popout() {
            await bridge.call("ui.popout");
            await options.windowHost!.popout(id);
          },
          close: () => options.windowHost!.close(),
          ...hudActions,
        }
        : undefined,
      layout: granted.includes("ui:layout") && options.layoutHost
        ? {
          acquireSidebarCollapse() {
            const handle = options.layoutHost!.acquireSidebarCollapse(id);
            scope.add(handle);
            return handle;
          },
        }
        : undefined,
      workspace: granted.includes("workspace:read")
        ? {
          worktrees: (input: { path: string; includeStatus?: boolean }) => bridge.call("workspace.worktrees", input),
          conflicts: (input: { sessions: Array<{ id: string; title?: string; cwd: string }> }) => bridge.call("workspace.conflicts", input),
        }
        : undefined,
      storage: {
        async get<T>(key: string, callOptions?: BridgeCallOptions) {
          const result = await bridge.call<{ value: unknown; found: boolean }>("storage.get", { key }, callOptions);
          if (!result.found) return undefined;
          // The core stores the exact JSON text it was given, so the value comes
          // back as that text. A plugin that stored `3` must read `3`, not `"3"`.
          return typeof result.value === "string" ? (JSON.parse(result.value) as T) : (result.value as T);
        },
        async set(key, value, callOptions?: BridgeCallOptions) {
          await bridge.call("storage.set", { key, value }, callOptions);
        },
        async delete(key, callOptions?: BridgeCallOptions) {
          await bridge.call("storage.delete", { key }, callOptions);
        },
        async list(prefix = "", callOptions?: BridgeCallOptions) {
          const result = await bridge.call<{ keys: string[] }>("storage.list", { prefix }, callOptions);
          return result.keys;
        },
        async claimLease(key: string, owner: string, ttlMs: number, callOptions?: BridgeCallOptions) {
          return bridge.call<{ acquired: boolean; owner?: string; expiresAt?: number }>("storage.lease", { op: "claim", key, owner, ttlMs }, callOptions);
        },
        async renewLease(key: string, owner: string, ttlMs: number, callOptions?: BridgeCallOptions) {
          return bridge.call<{ renewed: boolean; owner?: string; expiresAt?: number }>("storage.lease", { op: "renew", key, owner, ttlMs }, callOptions);
        },
        async releaseLease(key: string, owner: string, callOptions?: BridgeCallOptions) {
          return bridge.call<{ released: boolean; owner?: string; expiresAt?: number }>("storage.lease", { op: "release", key, owner }, callOptions);
        },
        async compareAndSet<T = unknown>(key: string, expected: unknown, value: unknown, callOptions?: BridgeCallOptions) {
          const params = expected === undefined
            ? { key, expectedExists: false, value }
            : { key, expectedExists: true, expected, value };
          const result = await bridge.call<{ swapped: boolean; found: boolean; current?: unknown }>("storage.cas", params, callOptions);
          const current = result.found && typeof result.current === "string"
            ? (JSON.parse(result.current) as T)
            : (result.current as T | undefined);
          return result.found
            ? { swapped: Boolean(result.swapped), found: true, current }
            : { swapped: Boolean(result.swapped), found: false };
        },
        ...(blobsApi ? { blobs: blobsApi } : {}),
      },
      log(level, message) {
        if (level === "error") console.error(`[plugin:${id}]`, message);
        else if (level === "warn") console.warn(`[plugin:${id}]`, message);
        else console.info(`[plugin:${id}]`, message);
        void bridge.call("log", { level, message }).catch(() => {});
      },
      ...(assetsApi ? { assets: assetsApi } : {}),
      onDispose(cleanup) {
        scope.add(cleanup);
      },
    };
    sandboxFaultReporters.set(builtContext, error => {
      reportFailure(id, error, "PLUGIN_SANDBOX_FAULT", "沙箱插件运行异常", {
        origin: activationOrigin,
      });
    });
    return builtContext;
  }

  async function invokeLocal(target: { command: string; ownerId?: string; args?: unknown }): Promise<unknown> {
    const commandName = typeof target?.command === "string" ? target.command.trim() : "";
    let ownerId = typeof target?.ownerId === "string" ? target.ownerId.trim() : "";
    if (!ownerId && commandName) {
      const matches: string[] = [];
      for (const entry of localCommands.values()) {
        if (entry.command === commandName) matches.push(entry.ownerId);
      }
      if (matches.length === 1) {
        ownerId = matches[0]!;
      }
    }
    if (!ownerId) throw new PluginError(502, "PLUGIN_COMMAND_PROTOCOL", "核心没有返回命令归属");
    const key = `${ownerId}:${commandName}`;
    if (!handlers.has(key)) {
      if (lazyEntries.has(ownerId)) {
        await ensureActivated(ownerId);
      } else if (activating.has(ownerId)) {
        await activating.get(ownerId)!.promise;
      }
    }
    const handler = handlers.get(key);
    if (!handler) {
      throw new PluginError(409, "PLUGIN_COMMAND_UNAVAILABLE", `命令 ${commandName} 在宿主端没有可执行实现`);
    }
    return await handler(target.args ?? null);
  }

  function activate(
    module: null | undefined,
    install: PluginInstallOptions & { executionMode: "sandbox"; frameSource: string },
  ): Promise<ActivePlugin>;
  function activate(
    module: PluginModule,
    install: PluginInstallOptions,
  ): Promise<ActivePlugin>;
  function activate(
    module: PluginModule | null | undefined,
    install: PluginInstallOptions,
  ): Promise<ActivePlugin> {
    const existing = active.get(install.id);
    if (existing) return Promise.resolve(existing);
    const inflight = activating.get(install.id);
    if (inflight && !inflight.cancelled) return inflight.promise;
    resetFaultBreakerIfRevisionChanged(install.id, install.version, install.revision);
    const isSandbox = install.executionMode === "sandbox";
    const sandboxBuilt =
      isSandbox && typeof install.frameSource === "string" && install.frameSource.trim()
        ? createSandboxPluginModule(install.frameSource, {
          id: install.id,
          contributes: install.contributes,
          granted: install.granted,
          kitStylesText: options.kitStylesText,
        })
        : null;
    const effectiveModule: PluginModule | null = module ?? sandboxBuilt?.module ?? null;
    const defaultSandboxSettingsModule: SettingsModule | undefined = sandboxBuilt?.settingsModule;
    const scope = new Scope();
    const ownedContainers = new Set<HTMLElement>();
    scope.add(() => ownedContainers.clear());
    const generation = ++generationSeq;
    currentGeneration.set(install.id, generation);
    const instance: ActivationInstance = {
      id: install.id,
      generation,
      token: install.token,
      revision: install.revision,
      scope,
      lifecycleController: new AbortController(),
      activePlugin: null,
      activatingEntry: null,
      pendingInitialMounts: new Set(),
      readyPending: false,
      readyReported: false,
      readyAttempts: 0,
      readyRetryTimer: null,
      disposing: false,
      disposed: false,
    };
    const activationOrigin: FaultOrigin = { kind: "activation", instance };
    let resolveEntry!: (plugin: ActivePlugin) => void;
    let rejectEntry!: (reason?: unknown) => void;
    let settled = false;
    const settleResolve = (plugin: ActivePlugin) => {
      if (settled) return;
      settled = true;
      resolveEntry(plugin);
    };
    const settleReject = (reason: unknown) => {
      if (settled) return;
      settled = true;
      rejectEntry(reason);
    };
    const promise = new Promise<ActivePlugin>((resolve, reject) => {
      resolveEntry = resolve;
      rejectEntry = reject;
    });
    const entry: ActivatingEntry = {
      instance,
      promise,
      scope,
      cancelled: false,
      failed: false,
      failure: undefined,
      mountFailure: null,
      deferredErrors: [],
      pendingMounts: new Set(),
      cancel() {
        settleReject(new PluginError(409, "PLUGIN_DISABLED", "插件已停用"));
      },
    };
    instance.activatingEntry = entry;
    activating.set(install.id, entry);
    const context = createContext(
      install.id,
      install.version,
      install.apiVersion ?? 2,
      install.granted,
      install.token,
      scope,
      ownedContainers,
      instance,
    );
    const sandboxInitialToken = isSandbox ? Symbol(`sandbox-initial:${install.id}`) : null;
    if (sandboxInitialToken) {
      instance.pendingInitialMounts.add(sandboxInitialToken);
      const toMountError = (cause: unknown): Error =>
        cause instanceof Error ? cause : new Error(String(cause ?? "沙箱插件挂载失败"));
      const trackSandboxSurfaceReady = (readyPromise: Promise<void>) => {
        const isActivatingNow = () =>
          activating.get(install.id) === entry
          && !entry.cancelled
          && !entry.failed
          && !instance.disposed;
        if (isActivatingNow()) {
          const tracked = readyPromise.catch(err => {
            if (err instanceof PluginError && err.code === "PLUGIN_SANDBOX_DISPOSED") {
              return;
            }
            if (!entry.mountFailure) {
              entry.mountFailure = toMountError(err);
            }
          });
          entry.pendingMounts.add(tracked);
          void tracked.finally(() => {
            entry.pendingMounts.delete(tracked);
          });
        }
        void readyPromise.then(
          () => {
            if (!isInstanceLive(instance)) return;
            if (instance.pendingInitialMounts.delete(sandboxInitialToken)) {
              void flushPendingReady(instance);
            }
          },
          err => {
            if (instance.disposed) return;
            if (err instanceof PluginError && err.code === "PLUGIN_SANDBOX_DISPOSED") {
              return;
            }
            if (instance.pendingInitialMounts.delete(sandboxInitialToken)) {
              instance.readyPending = false;
              clearReadyRetryTimer(instance);
              if (activating.get(install.id) === entry) {
                if (!entry.mountFailure) entry.mountFailure = toMountError(err);
              } else {
                reportFailure(install.id, err, "PLUGIN_SANDBOX_MOUNT_FAILED", "沙箱插件首次挂载失败", {
                  fatal: true,
                  origin: activationOrigin,
                });
              }
            }
          },
        );
      };
      sandboxReadyHooks.set(context, {
        readyTimeoutMs: activationTimeoutMs,
        authorizeUserAction: options.authorizeSandboxUserAction,
        trackSurfaceReady: trackSandboxSurfaceReady,
      });
      sandboxFaultReporters.set(context, error => {
        if (instance.pendingInitialMounts.has(sandboxInitialToken)) {
          instance.pendingInitialMounts.delete(sandboxInitialToken);
          instance.readyPending = false;
          clearReadyRetryTimer(instance);
          if (activating.get(install.id) === entry) {
            if (!entry.mountFailure) entry.mountFailure = toMountError(error);
          } else {
            reportFailure(install.id, error, "PLUGIN_SANDBOX_MOUNT_FAILED", "沙箱插件首次挂载失败", {
              fatal: true,
              origin: activationOrigin,
            });
          }
          return;
        }
        reportFailure(install.id, error, "PLUGIN_SANDBOX_FAULT", "沙箱插件运行异常", {
          origin: activationOrigin,
        });
      });
    }
    void (async () => {
      let activateResultHandled = false;
      const registerActivateCleanup = (activated: Awaited<ReturnType<PluginModule["activate"]>>) => {
        if (activateResultHandled) return;
        activateResultHandled = true;
        if (entry.cancelled || entry.failed || instance.disposing || instance.disposed) {
          disposeCleanupResult(activated);
          return;
        }
        if (activated && typeof activated === "object" && "dispose" in activated && typeof activated.dispose === "function") {
          scope.add(() => activated.dispose());
        } else if (typeof activated === "function") {
          // The module contract allows returning a plain cleanup function, so the
          // teardown a v2 plugin hands back must run on disable like any other.
          scope.add(activated);
        }
      };
      const activatePromise = new Promise<Awaited<ReturnType<PluginModule["activate"]>>>((resolve, reject) => {
        try {
          if (!effectiveModule) {
            throw new PluginError(
              400,
              "PLUGIN_SANDBOX_ENTRY_INVALID",
              isSandbox ? "沙箱插件缺少 frame 入口源码" : "插件入口模块不可用",
            );
          }
          resolve(effectiveModule.activate(context));
        } catch (error) {
          reject(error);
        }
      });
      void activatePromise.then(
        activated => {
          registerActivateCleanup(activated);
        },
        () => {},
      );
      let cancelActivationTimeout: (() => void) | null = null;
      scope.add(() => {
        cancelActivationTimeout?.();
        cancelActivationTimeout = null;
      });
      let result: Awaited<ReturnType<PluginModule["activate"]>>;
      try {
        result = await withActivationTimeout(
          (async () => {
            const activated = await activatePromise;
            if (entry.mountFailure) {
              throw entry.mountFailure;
            }
            while (!entry.cancelled && entry.pendingMounts.size > 0) {
              await Promise.all([...entry.pendingMounts]);
              if (entry.mountFailure) {
                throw entry.mountFailure;
              }
            }
            return activated;
          })(),
          `插件 ${install.id} 激活或初始挂载超过 ${activationTimeoutMs}ms 未完成`,
          cancel => {
            if (entry.cancelled || entry.failed || instance.disposed) {
              cancel();
            } else {
              cancelActivationTimeout = cancel;
            }
          },
        );
      } catch (error) {
        cancelActivationTimeout = null;
        const wasCurrentActivating = activating.get(install.id) === entry && !entry.cancelled;
        if (activating.get(install.id) === entry) activating.delete(install.id);
        entry.failed = true;
        // A plugin that mounts a surface and then throws must not leave that
        // surface behind: nothing recorded this scope as active, so without this
        // the nodes, listeners and timers it created would outlive every retry.
        stopInstance(instance);
        if (entry.cancelled || !wasCurrentActivating) {
          if (!active.has(install.id) && !activating.has(install.id)) pump.release(install.id);
          settleReject(pluginDisabledError());
          return;
        }
        const matchedDeferred = entry.deferredErrors.find(item => item.rawError === error || item.error === error);
        const failureSource = matchedDeferred ? matchedDeferred.error : error;
        const failure = tagErrorWithCode(failureSource, "PLUGIN_ACTIVATION_FAILED", "插件激活失败");
        entry.failure = failure;
        const alreadyReportedFatal =
          reportedFatalErrors.has(failure)
          || Boolean(error && typeof error === "object" && reportedFatalErrors.has(error));
        if (!alreadyReportedFatal) {
          reportFailure(install.id, failure, "PLUGIN_ACTIVATION_FAILED", "插件激活失败", {
            fatal: true,
            origin: { kind: "activation", instance, finalizingActivationFailure: true },
          });
        }
        if (currentGeneration.get(install.id) === instance.generation) {
          const remainingLazy = lazyEntries.get(install.id);
          if (remainingLazy && !remainingLazy.cancelled) {
            currentGeneration.set(install.id, remainingLazy.generation);
          } else {
            currentGeneration.delete(install.id);
          }
        }
        settleReject(failure);
        return;
      }
      cancelActivationTimeout = null;
      registerActivateCleanup(result);
      if (entry.cancelled || instance.disposed) {
        stopInstance(instance);
        if (activating.get(install.id) === entry) activating.delete(install.id);
        if (!active.has(install.id) && !activating.has(install.id)) pump.release(install.id);
        settleReject(pluginDisabledError());
        return;
      }
      const granted = [...install.granted];
      const schema = install.contributes?.settingsSchema;
      const hasSchema = Boolean(schema && normalizeSettingsSchemaFields(schema).length > 0);
      const plugin: ActivePlugin = {
        id: install.id,
        theme,
        async mountSettings(settingsModule, element, mountOptions) {
          assertInstanceLive(instance);
          const resolvedSettingsModule = settingsModule ?? defaultSandboxSettingsModule;
          const hasCustom = Boolean(resolvedSettingsModule);
          if (hasCustom && !granted.includes("ui:settings")) {
            throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有提供设置页的能力");
          }
          if (hasCustom && typeof resolvedSettingsModule!.renderSettings !== "function") {
            throw new Error("插件设置模块没有导出 renderSettings(ctx, element)");
          }
          if (!hasCustom && !hasSchema) {
            if (!granted.includes("ui:settings")) {
              throw new PluginError(403, "PLUGIN_CAPABILITY_DENIED", "插件没有提供设置页的能力");
            }
            throw new Error("插件设置模块没有导出 renderSettings(ctx, element)");
          }
          const signal = mountOptions?.signal;
          if (signal?.aborted) {
            throw Object.assign(new Error("插件设置页挂载已取消"), { code: "SETTINGS_MOUNT_CANCELLED" });
          }
          const mountRoot = createSettingsMountRoot(element);
          const isolated = mountRoot !== element;
          const clearRoot = () => {
            if (isolated) {
              mountRoot.remove?.();
              mountRoot.replaceChildren?.();
            } else {
              element.replaceChildren?.();
            }
          };
          const childScope = new Scope();
          let released = false;
          let cancelled = false;
          const release = () => {
            if (released) return;
            released = true;
            scope.remove(release);
            childScope.dispose();
            clearRoot();
          };
          const onAbort = () => {
            cancelled = true;
            release();
          };
          if (signal) {
            signal.addEventListener("abort", onAbort, { once: true });
            childScope.add(() => signal.removeEventListener("abort", onAbort));
          }
          scope.add(release);
          if (released) {
            if (cancelled || signal?.aborted) {
              throw Object.assign(new Error("插件设置页挂载已取消"), { code: "SETTINGS_MOUNT_CANCELLED" });
            }
            return { dispose: release };
          }
          if (isolated) {
            mountRoot.className = "ekdp-settings-mount";
            if (mountRoot.dataset) mountRoot.dataset.ekdpPlugin = install.id;
            element.replaceChildren?.();
            element.append(mountRoot);
          }
          const mountDoc = mountRoot.ownerDocument ?? resolveDoc() ?? undefined;
          ownedContainers.add(mountRoot);
          childScope.add(() => ownedContainers.delete(mountRoot));
          const settingsKit = createUIKit({
            document: mountDoc,
            theme,
            onDispose: cleanup => childScope.add(cleanup),
            mountOverlay: (overlay, meta) => mountPluginOverlay(install.id, granted, ownedContainers, overlay, meta),
            onCallbackError: (error, info) => {
              reportFailure(install.id, error, "PLUGIN_UI_CALLBACK_FAILED", `设置页 UI 组件 ${info.component}.${info.callback} 回调异常`, {
                origin: activationOrigin,
              });
            },
          });
          const settingsContext: PluginContext = {
            ...context,
            redact: createRedactor(),
            ui: {
              ...context.ui,
              onThemeChange: listener => subscribeTheme(childScope, listener),
              kit: settingsKit,
            },
            onDispose(cleanup) {
              childScope.add(cleanup);
            },
          };
          if (sandboxInitialToken) {
            const parentReadyHook = sandboxReadyHooks.get(context);
            if (parentReadyHook) {
              sandboxReadyHooks.set(settingsContext, parentReadyHook);
            }
            const parentFaultReporter = sandboxFaultReporters.get(context);
            if (parentFaultReporter) {
              sandboxFaultReporters.set(settingsContext, parentFaultReporter);
            }
          } else {
            sandboxFaultReporters.set(settingsContext, error => {
              reportFailure(install.id, error, "PLUGIN_SANDBOX_FAULT", "沙箱设置页运行异常", {
                origin: activationOrigin,
              });
            });
          }
          try {
            if (hasSchema && schema) {
              const saveHooks = { onSaved: () => options.onPluginSettingsSaved?.(install.token) };
              if (hasCustom) {
                const schemaHost = createSettingsMountRoot(mountRoot);
                schemaHost.className = "ekdp-schema-header";
                mountRoot.append(schemaHost);
                childScope.add(await renderSchemaSettings(settingsContext, schemaHost, schema, saveHooks));
                const customHost = createSettingsMountRoot(mountRoot);
                customHost.className = "ekdp-settings-custom";
                mountRoot.append(customHost);
                childScope.add(await resolvedSettingsModule!.renderSettings(settingsContext, customHost));
              } else {
                childScope.add(await renderSchemaSettings(settingsContext, mountRoot, schema, saveHooks));
              }
            } else if (resolvedSettingsModule) {
              childScope.add(await resolvedSettingsModule.renderSettings(settingsContext, mountRoot));
            }
          } catch (error) {
            const suppressed = cancelled || released || Boolean(signal?.aborted) || !isInstanceLive(instance);
            release();
            if (!suppressed) {
              reportFailure(install.id, error, "PLUGIN_SETTINGS_FAILED", "设置页挂载失败", {
                origin: activationOrigin,
              });
            }
            throw error;
          }
          if (released) {
            childScope.dispose();
            clearRoot();
          }
          return { dispose: release };
        },
        dispose() {
          if (active.get(install.id) === plugin) {
            deactivate(install.id);
          } else {
            stopInstance(instance);
          }
        },
      };
      instance.activePlugin = plugin;
      active.set(install.id, plugin);
      faultBreaker.reset(install.id);
      const deferred = entry.deferredErrors.splice(0, entry.deferredErrors.length);
      for (const item of deferred) {
        if (entry.cancelled || active.get(install.id) !== plugin) break;
        reportFailure(install.id, item.error, item.code, item.message, {
          origin: activationOrigin,
        });
      }
      if (entry.cancelled || active.get(install.id) !== plugin) {
        stopInstance(instance);
        if (active.get(install.id) === plugin) active.delete(install.id);
        if (activating.get(install.id) === entry) activating.delete(install.id);
        if (!active.has(install.id) && !activating.has(install.id)) pump.release(install.id);
        settleReject(pluginDisabledError());
        return;
      }
      instance.readyPending = true;
      await flushPendingReady(instance);
      if (entry.cancelled || active.get(install.id) !== plugin) {
        stopInstance(instance);
        if (active.get(install.id) === plugin) active.delete(install.id);
        if (activating.get(install.id) === entry) activating.delete(install.id);
        if (!active.has(install.id) && !activating.has(install.id)) pump.release(install.id);
        settleReject(pluginDisabledError());
        return;
      }
      await Promise.resolve(
        options.onActivated?.(install.id, { token: install.token, revision: install.revision }),
      ).catch(() => {});
      if (entry.cancelled || instance.disposed || active.get(install.id) !== plugin) {
        stopInstance(instance);
        if (active.get(install.id) === plugin) active.delete(install.id);
        if (activating.get(install.id) === entry) activating.delete(install.id);
        if (!active.has(install.id) && !activating.has(install.id)) pump.release(install.id);
        settleReject(pluginDisabledError());
        return;
      }
      if (activating.get(install.id) === entry) activating.delete(install.id);
      settleResolve(plugin);
    })().catch(settleReject);
    return promise;
  }

  function closeLazyPlaceholder(state: LazyEntryState): void {
    if (state.placeholderClosed) return;
    state.placeholderClosed = true;
    state.placeholderScope.dispose();
  }

  function releaseLazyCommand(pluginId: string, record: LazyCommandRegistration): void {
    if (record.committed || record.releaseRequested) return;
    record.releaseRequested = true;
    void (async () => {
      if (record.registration) {
        try {
          await record.registration;
        } catch { void 0; }
      }
      if (record.committed) return;
      const current = localCommands.get(record.localKey);
      if (current && current !== record.localEntry) return;
      if (current === record.localEntry) localCommands.delete(record.localKey);
      if (!record.registered || !record.token) return;
      record.registered = false;
      try {
        await options.commandHost?.unregister(pluginId, record.name, record.token);
      } catch { void 0; }
    })();
  }

  function rollbackLazyCommands(pluginId: string, state: LazyEntryState): void {
    for (const record of state.commands) {
      releaseLazyCommand(pluginId, record);
    }
  }

  function commitLazyCommands(state: LazyEntryState): void {
    for (const record of state.commands) {
      record.committed = true;
    }
  }

  function ensureActivated(id: string): Promise<ActivePlugin> {
    const existing = active.get(id);
    if (existing) return Promise.resolve(existing);
    const inflight = activating.get(id);
    if (inflight && !inflight.cancelled) return inflight.promise;
    const lazy = lazyEntries.get(id);
    if (!lazy) {
      return Promise.reject(new PluginError(404, "PLUGIN_NOT_FOUND", `插件 ${id} 未注册`));
    }
    if (lazy.activatingPromise) return lazy.activatingPromise;

    let handedOff = false;
    const run = (async () => {
      let loaded: { module?: PluginModule; token?: string; frameSource?: string };
      try {
        loaded = await withActivationTimeout(
          lazy.registration.load(),
          `插件 ${id} 模块加载超过 ${activationTimeoutMs}ms 未完成`,
        );
      } catch (error) {
        if (!lazy.cancelled && lazyEntries.get(id) === lazy) {
          const alreadyReportedFatal = Boolean(error && typeof error === "object" && reportedFatalErrors.has(error));
          if (!alreadyReportedFatal) {
            reportFailure(id, error, "PLUGIN_ACTIVATION_FAILED", "插件模块加载失败", {
              fatal: true,
              origin: {
                kind: "lazy",
                state: lazy,
                token: lazy.registration.token ?? "",
                revision: lazy.registration.revision,
              },
            });
          }
        }
        throw error;
      }
      if (lazy.cancelled || lazyEntries.get(id) !== lazy) {
        throw new PluginError(409, "PLUGIN_DISABLED", "插件已停用");
      }
      closeLazyPlaceholder(lazy);
      handedOff = true;
      const token = loaded.token ?? lazy.registration.token ?? "";
      if (token) {
        lazy.registration.token = token;
      }
      const instance = loaded.module
        ? await activate(loaded.module, {
          id: lazy.registration.id,
          version: lazy.registration.version,
          apiVersion: lazy.registration.apiVersion,
          revision: lazy.registration.revision,
          granted: lazy.registration.granted,
          token,
          contributes: lazy.registration.contributes,
          activationEvents: lazy.registration.activationEvents,
          executionMode: lazy.registration.executionMode,
          frameSource: loaded.frameSource ?? lazy.registration.frameSource,
        })
        : await activate(null, {
          id: lazy.registration.id,
          version: lazy.registration.version,
          apiVersion: lazy.registration.apiVersion,
          revision: lazy.registration.revision,
          granted: lazy.registration.granted,
          token,
          contributes: lazy.registration.contributes,
          activationEvents: lazy.registration.activationEvents,
          executionMode: "sandbox",
          frameSource: loaded.frameSource ?? lazy.registration.frameSource ?? "",
        });
      if (lazy.cancelled || lazyEntries.get(id) !== lazy) {
        rollbackLazyCommands(id, lazy);
        throw pluginDisabledError();
      }
      commitLazyCommands(lazy);
      lazyEntries.delete(id);
      return instance;
    })().catch(error => {
      if (handedOff) rollbackLazyCommands(id, lazy);
      if (lazyEntries.get(id) === lazy) {
        lazy.activatingPromise = null;
        if (!lazy.cancelled) {
          const alreadyReportedFatal = Boolean(error && typeof error === "object" && reportedFatalErrors.has(error));
          if (!alreadyReportedFatal) {
            reportFailure(id, error, "PLUGIN_ACTIVATION_FAILED", "插件懒激活失败", {
              fatal: true,
              origin: {
                kind: "lazy",
                state: lazy,
                token: lazy.registration.token ?? "",
                revision: lazy.registration.revision,
              },
            });
          }
        }
      }
      throw error;
    });

    lazy.activatingPromise = run;
    return run;
  }

  function registerLazy(registration: LazyPluginRegistration): Disposable {
    const id = registration.id;
    if (active.has(id) || activating.has(id)) {
      return { dispose: () => deactivate(id) };
    }
    const existingLazy = lazyEntries.get(id);
    if (existingLazy) {
      existingLazy.cancelled = true;
      closeLazyPlaceholder(existingLazy);
      rollbackLazyCommands(id, existingLazy);
      lazyEntries.delete(id);
    }

    resetFaultBreakerIfRevisionChanged(id, registration.version, registration.revision);
    const generation = ++generationSeq;
    currentGeneration.set(id, generation);

    const placeholderScope = new Scope();
    const state: LazyEntryState = {
      registration,
      generation,
      placeholderScope,
      activatingPromise: null,
      cancelled: false,
      placeholderClosed: false,
      commands: [],
    };
    lazyEntries.set(id, state);

    if (shouldActivateOnStartup(registration.activationEvents)) {
      void ensureActivated(id).catch(() => {});
      return { dispose: () => deactivate(id) };
    }

    const contributes = registration.contributes;
    if (contributes?.entries?.length) {
      for (const item of contributes.entries) {
        if (item.slot === "sidebar-nav" && registration.granted.includes("ui:sidebar-nav") && options.sidebarNavHost) {
          const handle = options.sidebarNavHost.register(id, {
            id: item.id,
            title: item.title,
            icon: item.icon,
            async open() {
              await ensureActivated(id);
              const real = registeredSidebarNavs.get(`${id}:${item.id}`);
              if (real) await real.open();
            },
          });
          placeholderScope.add(handle);
        } else if (
          (item.slot === "entry" || item.slot === "right-panel" || item.slot === "main-area")
          && registration.granted.includes("ui:entry")
          && options.entryHost
        ) {
          const handle = options.entryHost.register(id, {
            id: item.id,
            title: item.title,
            icon: item.icon,
            async open() {
              await ensureActivated(id);
              const real = registeredEntries.get(`${id}:${item.id}`);
              if (real) await real.open();
            },
          });
          placeholderScope.add(handle);
        }
      }
    }

    if (contributes?.commands?.length && registration.granted.includes("commands")) {
      for (const cmd of contributes.commands) {
        if (!cmd?.id) continue;
        const localKey = `${id}:${cmd.id}`;
        const localEntry = { ownerId: id, command: cmd.id, title: cmd.title };
        const record: LazyCommandRegistration = {
          name: cmd.id,
          localKey,
          localEntry,
          token: "",
          registration: null,
          registered: false,
          releaseRequested: false,
          committed: false,
        };
        state.commands.push(record);
        localCommands.set(localKey, localEntry);
        placeholderScope.add(() => {
          releaseLazyCommand(id, record);
        });
      }
      if (options.commandHost && state.commands.length > 0) {
        const registerWithToken = (resolvedToken: string) => {
          const tasks: Promise<void>[] = [];
          for (const record of state.commands) {
            if (state.cancelled || state.placeholderClosed || lazyEntries.get(id) !== state) break;
            record.token = resolvedToken;
            const registration = Promise.resolve(
              options.commandHost!.register(id, record.name, resolvedToken),
            ).then(() => {
              record.registered = true;
            });
            record.registration = registration;
            tasks.push(registration);
          }
          return Promise.all(tasks).then(() => undefined);
        };
        if (registration.token) {
          const capturedToken = registration.token;
          void registerWithToken(capturedToken).catch(error => {
            if (!state.cancelled && !state.placeholderClosed && lazyEntries.get(id) === state) {
              reportFailure(id, error, "PLUGIN_COMMAND_REGISTER_FAILED", "注册懒加载命令失败", {
                origin: { kind: "lazy", state, token: capturedToken, revision: registration.revision },
              });
            }
          });
        } else if (typeof registration.resolveToken === "function") {
          void (async () => {
            const resolvedToken = await registration.resolveToken!();
            if (state.cancelled || state.placeholderClosed || lazyEntries.get(id) !== state) return;
            if (!resolvedToken) {
              throw new PluginError(401, "PLUGIN_TOKEN_UNAVAILABLE", `懒加载插件 ${id} 缺少令牌，无法注册命令`);
            }
            registration.token = resolvedToken;
            await registerWithToken(resolvedToken);
          })().catch(error => {
            if (!state.cancelled && !state.placeholderClosed && lazyEntries.get(id) === state) {
              reportFailure(id, error, "PLUGIN_COMMAND_REGISTER_FAILED", "注册懒加载命令失败", {
                origin: {
                  kind: "lazy",
                  state,
                  token: registration.token ?? "",
                  revision: registration.revision,
                },
              });
            }
          });
        } else {
          reportFailure(
            id,
            new PluginError(401, "PLUGIN_TOKEN_UNAVAILABLE", `懒加载插件 ${id} 缺少令牌，无法注册命令`),
            "PLUGIN_COMMAND_REGISTER_FAILED",
            "注册懒加载命令失败",
            {
              origin: { kind: "lazy", state, token: "", revision: registration.revision },
            },
          );
        }
      }
    }

    return {
      dispose() {
        if (lazyEntries.get(id) === state) {
          state.cancelled = true;
          closeLazyPlaceholder(state);
          rollbackLazyCommands(id, state);
          lazyEntries.delete(id);
          if (currentGeneration.get(id) === state.generation) {
            currentGeneration.delete(id);
          }
        }
      },
    };
  }

  async function triggerActivation(event: PluginActivationEvent, pluginId?: string): Promise<ActivePlugin[]> {
    const matched: string[] = [];
    for (const [id, entry] of [...lazyEntries.entries()]) {
      if (pluginId && id !== pluginId) continue;
      const events = entry.registration.activationEvents ?? [];
      if (events.includes(event) || (event === "onSettings" && pluginId === id)) {
        matched.push(id);
      }
    }
    const settled = await Promise.allSettled(matched.map(id => ensureActivated(id)));
    const activated: ActivePlugin[] = [];
    let firstError: unknown = undefined;
    let hasError = false;
    for (const outcome of settled) {
      if (outcome.status === "fulfilled") {
        activated.push(outcome.value);
      } else if (!hasError) {
        hasError = true;
        firstError = outcome.reason;
      }
    }
    if (hasError) throw firstError;
    return activated;
  }

  function syncSlots(slot?: SlotName): void {
    if (dynamicSlotMounts.size === 0) return;
    for (const record of [...dynamicSlotMounts]) {
      if (!slot || record.slot === slot) record.sync();
    }
  }

  function triggerSlot(slot: string): Promise<ActivePlugin[]> {
    syncSlots(slot as SlotName);
    return triggerActivation(`onSlot:${slot}`);
  }

  function deactivate(id: string): void {
    const lazy = lazyEntries.get(id);
    if (lazy) {
      lazy.cancelled = true;
      closeLazyPlaceholder(lazy);
      rollbackLazyCommands(id, lazy);
      lazyEntries.delete(id);
    }
    const inflight = activating.get(id);
    if (inflight) {
      inflight.cancelled = true;
      activating.delete(id);
      stopInstance(inflight.instance);
      inflight.cancel();
    }
    const plugin = active.get(id);
    if (plugin) {
      active.delete(id);
      plugin.dispose();
    }
    currentGeneration.delete(id);
    for (const key of [...registeredEntries.keys()]) {
      if (key.startsWith(`${id}:`)) registeredEntries.delete(key);
    }
    for (const key of [...registeredSidebarNavs.keys()]) {
      if (key.startsWith(`${id}:`)) registeredSidebarNavs.delete(key);
    }
    for (const key of [...localCommands.keys()]) {
      if (key.startsWith(`${id}:`)) localCommands.delete(key);
    }
    // Dropping this plugin's subscriptions leaves the shared loop running for
    // every other plugin.
    if (!active.has(id) && !activating.has(id)) pump.release(id);
  }

  return {
    activate,
    registerLazy,
    ensureActivated,
    triggerActivation,
    triggerSlot,
    syncSlots,
    hasLazy: (id: string) => lazyEntries.has(id),
    listLazy: () => [...lazyEntries.keys()],
    listCommands: () => [...localCommands.values()].map(item => ({ ...item })),
    deactivate,
    get: (id: string) => active.get(id) ?? null,
    faultBreaker,
    invokeLocal,
    dispose() {
      for (const id of [...lazyEntries.keys()]) deactivate(id);
      for (const id of [...activating.keys()]) deactivate(id);
      for (const id of [...active.keys()]) deactivate(id);
      for (const record of [...dynamicSlotMounts]) record.dispose();
      dynamicSlotMounts.clear();
      lastPluginIdentity.clear();
      for (const layer of [...activeFloatingLayers]) cleanupFloatingLayerIfEmpty(layer);
      activeFloatingLayers.clear();
      for (const styleHandle of docStyleHandles.values()) styleHandle.dispose();
      docStyleHandles.clear();
      pump.stop();
      reads.clear();
      hub.dispose();
    },
    /** Diagnostics for active event connections. */
    eventLoops: () => pump.loopCount,
    /** Diagnostics for the plugin page: how many decorators and plugins are live. */
    stats() {
      return { plugins: active.size, decorators: hub.count };
    },
    hostSupported: () => DecorationHub.hostSupported(document),
  };
}

export type PluginRuntime = ReturnType<typeof createPluginRuntime>;

function createSettingsMountRoot(element: HTMLElement): HTMLElement {
  const fromOwner = element.ownerDocument?.createElement?.("div");
  if (fromOwner) return fromOwner;
  const fromGlobal = typeof document !== "undefined" ? document?.createElement?.("div") : null;
  if (fromGlobal) return fromGlobal;
  const ctor: unknown = (element as { constructor?: unknown })?.constructor;
  if (typeof ctor === "function" && ctor !== Object) {
    try {
      const created = new (ctor as new (tag: string) => HTMLElement)("div");
      if (created && typeof created === "object" && typeof (created as { remove?: unknown }).remove === "function") {
        return created;
      }
    } catch {
      // Fall back to the caller container if the test element cannot construct a child node.
    }
  }
  return element;
}

function bytesToBase64(bytes: Uint8Array): string {
  // Chunked so a large file cannot blow the argument limit of String.fromCharCode.
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

const UI_FONT_FALLBACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", system-ui, "Ubuntu Sans", Ubuntu, "Adwaita Sans", Cantarell, "Noto Sans", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", sans-serif';
const MONO_FONT_FALLBACK = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace';

export const LIGHT_THEME_TOKENS: Readonly<PluginThemeTokens> = Object.freeze({
  "--color-bg": "#ffffff",
  "--color-bg-secondary": "#f5f5f5",
  "--color-surface": "#ffffff",
  "--color-surface-elevated": "#ffffff",
  "--color-text": "rgba(0, 0, 0, 0.9)",
  "--color-text-secondary": "#626262",
  "--color-text-muted": "#686868",
  "--color-line": "rgba(0, 0, 0, 0.12)",
  "--color-border": "rgba(0, 0, 0, 0.16)",
  "--color-hover": "rgba(0, 0, 0, 0.05)",
  "--color-active": "rgba(0, 0, 0, 0.09)",
  "--blue": "#1783ff",
  "--color-accent": "#1783ff",
  "--color-success": "#27865a",
  "--color-warning": "#b4761f",
  "--color-danger": "#c64b52",
  "--radius-sm": "6px",
  "--radius-md": "8px",
  "--radius-lg": "12px",
  "--shadow-sm": "0 1px 2px rgba(0, 0, 0, 0.06)",
  "--shadow-md": "0 8px 24px rgba(0, 0, 0, 0.12)",
  "--font-ui": UI_FONT_FALLBACK,
  "--font-mono": MONO_FONT_FALLBACK,
  "--text-xs": "11px",
  "--text-sm": "12.5px",
  "--text-md": "14px",
  "--space-1": "4px",
  "--space-2": "8px",
  "--space-3": "12px",
  "--space-4": "16px",
  "--space-5": "20px",
  "--space-6": "24px",
});

export const DARK_THEME_TOKENS: Readonly<PluginThemeTokens> = Object.freeze({
  "--color-bg": "#121212",
  "--color-bg-secondary": "#1a1a1a",
  "--color-surface": "#1b1b1b",
  "--color-surface-elevated": "#242424",
  "--color-text": "rgba(255, 255, 255, 0.88)",
  "--color-text-secondary": "#b4b4b4",
  "--color-text-muted": "#8f8f8f",
  "--color-line": "rgba(255, 255, 255, 0.12)",
  "--color-border": "rgba(255, 255, 255, 0.16)",
  "--color-hover": "rgba(255, 255, 255, 0.06)",
  "--color-active": "rgba(255, 255, 255, 0.11)",
  "--blue": "#1a88ff",
  "--color-accent": "#1a88ff",
  "--color-success": "#67ca8c",
  "--color-warning": "#e3b654",
  "--color-danger": "#ff8a8c",
  "--radius-sm": "6px",
  "--radius-md": "8px",
  "--radius-lg": "12px",
  "--shadow-sm": "0 1px 2px rgba(0, 0, 0, 0.28)",
  "--shadow-md": "0 12px 32px rgba(0, 0, 0, 0.45)",
  "--font-ui": UI_FONT_FALLBACK,
  "--font-mono": MONO_FONT_FALLBACK,
  "--text-xs": "11px",
  "--text-sm": "12.5px",
  "--text-md": "14px",
  "--space-1": "4px",
  "--space-2": "8px",
  "--space-3": "12px",
  "--space-4": "16px",
  "--space-5": "20px",
  "--space-6": "24px",
});

const TOKEN_ALIASES: Partial<Record<keyof PluginThemeTokens, readonly string[]>> = {
  "--color-bg-secondary": ["--panel", "--panel2", "--surface-sunken"],
  "--color-surface": ["--panel", "--surface"],
  "--color-surface-elevated": ["--panel2", "--surface-raised", "--panel"],
  "--color-text-muted": ["--color-text-faint", "--color-text-secondary"],
  "--color-border": ["--color-line", "--line"],
  "--color-accent": ["--blue", "--accent"],
  "--font-mono": ["--mono"],
};

export function defaultTheme(): PluginTheme {
  const doc = typeof document === "undefined" ? null : document.documentElement;
  const configured = doc?.dataset?.colorScheme ?? doc?.dataset?.theme;
  const media = globalThis.matchMedia?.("(prefers-color-scheme: dark)");
  const scheme = configured === "light" || (configured !== "dark" && media?.matches === false) ? "light" : "dark";
  const style = doc && typeof getComputedStyle === "function" ? getComputedStyle(doc) : null;
  const fallback = scheme === "light" ? LIGHT_THEME_TOKENS : DARK_THEME_TOKENS;
  const tokens: PluginThemeTokens = { ...fallback };
  const readVar = (name: string): string => style?.getPropertyValue(name)?.trim() ?? "";

  for (const name of Object.keys(fallback) as Array<keyof PluginThemeTokens>) {
    const direct = readVar(String(name));
    if (direct) {
      tokens[name] = direct;
      continue;
    }
    const aliases = TOKEN_ALIASES[name];
    if (aliases) {
      for (const alias of aliases) {
        const value = readVar(alias);
        if (value) {
          tokens[name] = value;
          break;
        }
      }
    }
  }
  return { scheme, tokens };
}

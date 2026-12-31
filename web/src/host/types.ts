import type {
  BrowserHost,
  Cleanup,
  Disposable,
  EntryDefinition,
  EntryMountHost,
  LayoutHost,
  MainAreaDefinition,
  MainAreaHandle,
  MainAreaHost,
  PluginActivationEvent,
  PluginContributes,
  PluginExecutionMode,
  PluginModule,
  RightPanelDefinition,
  RightPanelHandle,
  RightPanelHost,
  SettingsModule,
  SettingsSlotHost,
  SettingsSlotSection,
  SidebarNavDefinition,
  SidebarNavHost,
  SlotElement,
  SlotName,
} from '../plugin-runtime/context.js';
import type {
  DOMContractEvaluation,
  DOMContractProbe,
  DOMContractState,
  SettingsSlotTarget,
} from '../plugin-runtime/contracts.js';
import type {
  EntryMountManager,
  EntryPlan,
  EntrySurfaceGates,
} from '../plugin-runtime/entries.js';
import type { FaultDecision, PluginFaultBreaker } from '../plugin-runtime/fault-breaker.js';
import type { PluginHostBridge } from '../plugin-runtime/host.js';
import type { ActivePlugin, PluginRuntime, SandboxPluginModuleMeta } from '../plugin-runtime/runtime.js';
import type {
  SandboxFrameHandle,
  SandboxFrameOptions,
  SandboxSrcdocOptions,
} from '../plugin-runtime/sandbox.js';
import type { SchedulerNotificationPayload, SchedulerNotifyEnv } from '../plugin-runtime/scheduler-notify.js';
import type { UIKitStylesHandle, UIKitStylesOptions } from '../plugin-runtime/ui/kit.js';

export type {
  ActivePlugin,
  BrowserHost,
  Cleanup,
  DOMContractEvaluation,
  DOMContractProbe,
  DOMContractState,
  Disposable,
  EntryDefinition,
  EntryMountHost,
  EntryMountManager,
  EntryPlan,
  EntrySurfaceGates,
  FaultDecision,
  LayoutHost,
  MainAreaDefinition,
  MainAreaHandle,
  MainAreaHost,
  PluginActivationEvent,
  PluginContributes,
  PluginFaultBreaker,
  PluginHostBridge,
  PluginModule,
  PluginRuntime,
  RightPanelDefinition,
  RightPanelHandle,
  RightPanelHost,
  SettingsModule,
  SettingsSlotHost,
  SettingsSlotSection,
  SettingsSlotTarget,
  SidebarNavDefinition,
  SidebarNavHost,
  SlotElement,
  SlotName,
};

export type { SharedDOMObserver, SharedDOMObserverOptions } from './dom-observer.js';
export type { SidebarTidyService } from './sidebar-tidy.js';

export interface RendererInstallOptions {
  endpoint: string;
  bridgeKey: string;
  instanceId?: string;
  moduleSource: string;
  cssSource?: string;
  coreURL?: string;
  bundleHash?: string;
  appVersion?: string;
  electron?: string;
  /** Bootstrap-assigned monotonic theme epoch; falls back to the install seq when absent (old core). */
  themeEpoch?: number;
  surface?: 'host' | 'settings' | 'plugin';
  transport?: string;
  popout?: boolean;
  hud?: boolean;
  theme?: string;
  nativeFeatures?: string[];
  pluginId?: string;
  sourceSessionId?: string;
  activationTimeoutMs?: number;
}

export interface RendererInstallResult {
  status: 'installed' | 'removed';
  surface: string;
  domRevision?: number;
  themeEpoch?: number;
}

export interface BridgeRequestOptions {
  signal?: AbortSignal | null;
}

export interface BridgeError extends Error {
  code?: string;
  status?: number;
  kapCode?: number;
  retryable?: boolean;
  cause?: unknown;
}

export interface BridgeTransport {
  request(action: string, payload?: Record<string, unknown>, reqOptions?: BridgeRequestOptions): Promise<any>;
}

export interface BridgeEnv {
  window?: Window & Record<string, any>;
  URL?: typeof URL;
  Blob?: typeof Blob;
}

export interface NativeInstallControl {
  seq: number;
  chain: Promise<unknown>;
}

export interface NativePublishedUI {
  mainBridgeCore: string;
  bundleHash: string;
  remove(): Promise<void>;
  mountSessions(extraIds: string[]): Promise<void>;
  pickSession(exclude?: string[]): Promise<string>;
  openOfficial(id: string): { opened: boolean };
  activateSession(id: string): { opened: boolean };
  openSettings(tab?: string): Promise<void>;
  invokeEntry(action: string): boolean;
  contracts(): DOMContractProbe[];
  readonly plugins: { stats(): unknown; eventLoops(): unknown } | null;
  readonly sidebarRefs: number;
  readonly sidebarCollapsed: boolean | null;
}

export interface PendingNativeUI {
  remove(): Promise<void>;
}

export interface ProviderEnhanceHandle {
  install(options?: { excludeOrigins?: string[]; readOfficialConfig?: () => unknown; enabled?: boolean }): void;
  remove(): void;
  clearDecorations?(): void;
  setEnabled?(enabled: boolean): void;
  scan?(): void;
}

export interface SurfaceHandle {
  updateContext?(context?: unknown): void;
  unmount(): void;
}

export interface EventChannel {
  close(): void;
  subscribe?(scope: string, listener: (payload: any) => void): () => void;
}

export interface NativeHostHandle {
  subscribe(scope: string, listener: (payload: any) => void): () => void;
  request(action: string, payload?: unknown): Promise<any>;
  close(): void;
}

export interface HostBundleModule {
  UI_KIT_STYLES?: string;
  ensureUIKitStyles?(target?: Document | ShadowRoot | null, options?: UIKitStylesOptions): UIKitStylesHandle;
  createEventChannel(transport: BridgeTransport): EventChannel;
  createNativeHost(
    transport: BridgeTransport,
    options: Record<string, unknown>,
    channel: EventChannel,
  ): NativeHostHandle;
  mountSurface(element: HTMLElement, surface: string, options: Record<string, unknown>): SurfaceHandle;
  createPluginRuntime(options: Record<string, unknown>): PluginRuntime & {
    stats?(): unknown;
    eventLoops?(): unknown;
    hasLazy?(id: string): boolean;
    ensureActivated?(id: string): Promise<ActivePlugin>;
    registerLazy?(registration: Record<string, unknown>): Disposable;
    triggerSlot?(slot: string): Promise<unknown>;
    invokeLocal?(target: unknown): Promise<unknown>;
  };
  createFaultBreaker?(): PluginFaultBreaker;
  activationTimeoutMs?: number;
  ensureFloatingLayer?(doc?: Document | null): HTMLElement | null;
  shouldActivateOnStartup?(activationEvents?: readonly string[]): boolean;
  createEntryMountManager(options: {
    document: Document;
    openPanel?: () => void;
    onError?: (pluginId: string | undefined, error: any) => void;
  }): EntryMountManager;
  mountMainAreaSurface(options: {
    document: Document;
    container: Element;
    pluginId: string;
    definition: MainAreaDefinition;
    window: Window;
  }): MainAreaHandle;
  createDOMContractState(): DOMContractState;
  evaluateDOMContracts(document: Document, previous?: DOMContractState): DOMContractEvaluation;
  findChatHeaderTail(document: Document): Element | null;
  findComposerToolbarAnchor?(document: Document): Element | null;
  findProviderFormAnchor?(document: Document): Element | null;
  findOfficialSettingsPanel(document: Document, key: string): Element | null;
  findOfficialSettingsSection(panel: Element, document: Document, key: string): Element | null;
  findOfficialSettingsTab(document: Document, key: string): Element | null;
  findRightPanelContainers?(document: Document): Element[];
  findSessionInfoAvailableContainers?(document: Document): Element[];
  findSessionInfoKeepAliveAnchor(document: Document): { aside: Element; folders: Element | null; before: Element | null } | null;
  findSettingsDialogParts(document: Document): {
    dialog: Element;
    tabList: Element | null;
    body: Element | null;
    officialTabs: Element[];
    standalonePlugins: boolean;
  } | null;
  findSidebarNewChatButtons?(document: Document): Element[];
  findSidebarToggleButton(document: Document, action: 'collapse' | 'expand'): HTMLElement | null;
  hasActiveSettingsSubpage(container: Element | null): boolean;
  resolveSettingsSlotTarget?(
    document: Document,
    section: SettingsSlotSection,
    fallbackHost?: Element | null,
  ): SettingsSlotTarget | null;
  loadPluginModule(source: string, requiredExport: string): Promise<any>;
  pluginEntryPath(path: string): string;
  mountSandboxFrame?(options: SandboxFrameOptions): SandboxFrameHandle;
  buildSandboxSrcdoc?(
    frameSourceOrOptions: string | SandboxSrcdocOptions,
    extraOptions?: Omit<SandboxSrcdocOptions, 'frameSource'>,
  ): string;
  createSandboxPluginModule?(
    frameSource: string,
    meta: SandboxPluginModuleMeta,
  ): { module: PluginModule; settingsModule?: SettingsModule };
  dispatchSchedulerNotification?(payload: SchedulerNotificationPayload, env: SchedulerNotifyEnv): void;
}

export interface PluginFaultIdentity {
  token?: string;
  revision?: number | string;
  localRevision?: string;
}

export interface PluginEntryRecord {
  pluginId: string;
  definition: EntryDefinition;
  faultIdentity: PluginFaultIdentity;
}

export interface PluginSidebarNavRecord {
  pluginId: string;
  definition: SidebarNavDefinition;
  faultIdentity: PluginFaultIdentity;
}

export interface PluginPanelRecord {
  wrapper: HTMLDivElement;
  tab: HTMLButtonElement;
  titleSpan: HTMLSpanElement;
  close: HTMLButtonElement;
  host: HTMLDivElement;
  opened: boolean;
  returnTabId: string | null;
  dispose?: () => void;
}

export interface PluginMainAreaRecord extends MainAreaHandle {
  mode: 'page' | 'split';
}

export interface LocalScopeHandle {
  add(cleanup: Cleanup | void | null | undefined): void;
  dispose(): void;
}

export interface PluginSettingsSlotRecord {
  key: string;
  pluginId: string;
  section: SettingsSlotSection;
  render: (element: HTMLElement) => Cleanup | void | Promise<Cleanup | void>;
  faultIdentity: PluginFaultIdentity;
  hostEl: HTMLDivElement | null;
  scope: LocalScopeHandle | null;
  mountedTarget: SettingsSlotTarget | null;
  hasRenderedOnce: boolean;
  disposed: boolean;
  dispose(): void;
}

export interface PluginActivatingRecord {
  revision: string;
  coreRevision: number | string;
  token: string;
  runtime: HostBundleModule['createPluginRuntime'] extends (...args: any[]) => infer R ? R : any;
  cancelled: boolean;
  promise: Promise<void> | null;
  cancel(): void;
}

export interface PluginSettingsRequestRecord {
  seq: number;
  cancelled: boolean;
  waitingForActivation: boolean;
  loadingAsset: boolean;
  matchesPlugin?: (item: PluginDescriptor) => boolean;
  unmountedError: Error | null;
  release: Disposable | null;
  disposed: boolean;
  disposeOwned: (() => void) | null;
  controller: AbortController | null;
}

export interface PluginDescriptor {
  id: string;
  enabled: boolean;
  state?: string;
  version: string;
  updatedAt?: string;
  revision?: number;
  apiVersion?: number;
  capabilities?: string[];
  token?: string;
  executionMode?: PluginExecutionMode;
  entry?: { renderer?: string; settings?: string; frame?: string };
  contributes?: PluginContributes;
  activationEvents?: PluginActivationEvent[];
}

export interface OfficialSectionEntry {
  key: string;
  surface: string;
  hostEl: HTMLDivElement;
  handle: SurfaceHandle;
}

export interface UpdateStatusPayload {
  state: string;
  currentVersion?: string;
  latestVersion?: string;
  canApply?: boolean;
  totalBytes?: number;
  downloadedBytes?: number;
  error?: string;
  note?: string;
  cannotApplyReason?: string;
  releaseNotes?: string;
  releaseUrl?: string;
}

export interface PluginUpdateBannerItem {
  id: string;
  name: string;
  currentVersion: string;
  latestVersion: string;
  canApply: boolean;
  canBatch: boolean;
  cannotApplyReason?: string;
  requiresCoreUpdate: boolean;
  needsConsent: boolean;
  addedCapabilities: string[];
  addedPrivileged: string[];
}

export interface UpdatePaintedState {
  popover: HTMLDivElement;
  shape: string;
  fill: HTMLSpanElement | null;
  progress: HTMLParagraphElement | null;
  title: HTMLElement | null;
}

export interface OfficialPanelContract {
  showPanel?(): void;
  hidePanel?(): void;
  activateTab?(id: string): void;
  activeTabId?: { value: string | null };
  previewWidth?: { value: number };
  panelTabs?: { value: Array<{ id: string }> };
}

export interface RendererState {
  module: HostBundleModule;
  request: BridgeTransport['request'];
  channel: EventChannel;
  features: { multiSession: boolean };
  handles: Set<SurfaceHandle>;
  entryMount: EntryMountManager | null;
  sidebarRefs: number;
  sidebarCollapsed: boolean | null;
  observer: (() => void) | null;
  ensureFrame: number | ReturnType<typeof setTimeout> | null;
  ensureCancel: ((handle: any) => void) | null;
  sessionContainer: Element | null;
  sessionHeader: Element | null;
  sessionHeaderObserver: ResizeObserver | null;
  sessionHostElement: HTMLDivElement | null;
  sessionHandle: SurfaceHandle | null;
  addBeside?: (id: string) => void;
  sessionRelease: (() => void) | null;
  sessionSidebarRelease: (() => void) | null;
  picker: HTMLDialogElement | null;
  providerEnhance: ProviderEnhanceHandle | null;
  settingsDialog: Element | null;
  settingsList: Element | null;
  settingsBody: Element | null;
  settingsTabs: Map<string, HTMLElement>;
  settingsHost: HTMLDivElement | null;
  settingsHandle: SurfaceHandle | null;
  settingsActiveTab: string | null;
  settingsRelease: (() => void) | null;
  settingsObserver: (() => void) | null;
  settingsScrollTimer?: ReturnType<typeof setTimeout> | null;
  updateStatus: UpdateStatusPayload | null;
  pluginUpdates: PluginUpdateBannerItem[];
  pluginUpdateBusy: boolean;
  pluginUpdateNote: string;
  pluginUpdateError: string;
  updatePill: HTMLButtonElement | null;
  updatePopover: HTMLDivElement | null;
  updateOutside: ((event: Event) => void) | null;
  updateKeydown: ((event: KeyboardEvent) => void) | null;
  updatePillDigest: string;
  updatePainted: UpdatePaintedState | null;
  unsubscribeUpdate: (() => void) | null;
  officialSections: Map<string, OfficialSectionEntry>;
  officialAuthRefresh: Promise<void> | null;
  officialPluginsTabActive: boolean;
  officialPluginsTabPending: boolean;
  officialPluginsPanel: Element | null;
  officialPluginsSeg: Element | null;
  officialPluginsTabBtn: HTMLElement | null;
  officialPluginsSegClick: ((event: Event) => void) | null;
  seenSchedulerNotifyTags: Set<string>;
  unsubscribeSchedule: (() => void) | null;
  unsubscribeConfig: (() => void) | null;
  unsubscribeAccounts: (() => void) | null;
  unsubscribeSession?: (() => void) | null;
  unsubscribeFeatures?: (() => void) | null;
  unsubscribePlugins?: (() => void) | null;
  removed: boolean;
  pluginEntries: Map<string, PluginEntryRecord>;
  pluginSidebarNav: Map<string, PluginSidebarNavRecord>;
  pluginPanels: Map<string, PluginPanelRecord>;
  pluginMainAreas: Map<string, PluginMainAreaRecord>;
  pluginSettingsSlots: Map<string, PluginSettingsSlotRecord>;
  faultBreaker: PluginFaultBreaker | null;
  activePluginPanel: string | null;
  panelContract: { shell: Element | null; root: unknown; value: OfficialPanelContract | undefined } | null;
  plugins: ReturnType<HostBundleModule['createPluginRuntime']> | null;
  popoutRoot: HTMLDivElement | null;
  pluginReleases: Map<string, () => void>;
  pluginRevisions: Map<string, string>;
  pluginCoreRevisions: Map<string, number | string>;
  pluginActivationErrors?: Map<string, { revision: string; error: unknown }>;
  pluginActivating: Map<string, PluginActivatingRecord>;
  kitStyles: UIKitStylesHandle | null;
  pluginSyncStep: Promise<void> | null;
  deferPluginActivations: boolean;
  pluginTokens: Map<string, string>;
  pluginAssets: Map<string, any>;
  pluginSettings: Map<string, Disposable>;
  pluginSettingsRequests: Map<string, PluginSettingsRequestRecord>;
  pluginList?: PluginDescriptor[];
  pluginListSignature?: string;
  safeMode: boolean;
  watchedSession: string;
  browserNavListeners: Map<string, Set<(url: string) => void>>;
  contractState: DOMContractState;
  contracts: DOMContractEvaluation | null;
  lastContractDigest: string;
  contractReportTimer: ReturnType<typeof setTimeout> | null;
  remove?: () => Promise<void>;
  syncPlugins?: (syncOpts?: { waitForActivationMs?: number }) => Promise<void>;
  mountPluginSettings?: PluginHostBridge['mountSettings'];
}

export interface HostBridgeClient {
  windowsLoopback: boolean;
  nativeStringify: typeof JSON.stringify;
  nativeParse: typeof JSON.parse;
  bridgeRequest(action: string, payload?: Record<string, unknown>, reqOptions?: BridgeRequestOptions): Promise<any>;
  transport: BridgeTransport;
  coreFetch(method: string, path: string, body?: unknown, reqOptions?: BridgeRequestOptions): Promise<any>;
  coreGet(path: string, reqOptions?: BridgeRequestOptions): Promise<any>;
  corePost(path: string, body?: unknown, reqOptions?: BridgeRequestOptions): Promise<any>;
  pluginRequest(path: string, body?: unknown, reqOptions?: BridgeRequestOptions): Promise<any>;
}

export interface InstallSession {
  freeze: typeof Object.freeze;
  installCtrl: NativeInstallControl;
  mySeq: number;
  isStale(): boolean;
  pendingUI: PendingNativeUI;
  teardownDone: Promise<unknown>;
  setActiveRemove(fn: () => Promise<void>): void;
}

declare global {
  function createProviderEnhance(options?: {
    request: BridgeTransport['request'];
    officialOrigin?: string;
    excludeOrigins?: string[];
    readOfficialConfig?: () => unknown;
    retryDelayMs?: number;
  }): ProviderEnhanceHandle;

  interface Window {
    __ekdNativeInstall?: NativeInstallControl;
    __ekdNativeUI?: NativePublishedUI | PendingNativeUI;
    __ekdPluginBrowserNavigated?: (payload: { pluginId?: string; viewId?: string; url?: string }) => void;
    kimiDesktop?: {
      showOpenDialog?(options: Record<string, unknown>): Promise<{ canceled?: boolean; filePaths?: string[] }>;
      getPathForFile?(file: File): string;
      showWindow?(): void;
    };
  }
}

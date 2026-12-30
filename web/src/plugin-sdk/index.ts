/**
 * Public KimiCode+ Plugin SDK type declarations.
 *
 * Every interface here describes the capability-gated contract passed to a
 * plugin's `activate(ctx)` and `renderSettings(ctx, element)` entry points.
 */

import type { PluginRedactor } from "./redact.js";

export * from "./redact.js";

export type SlotName =
  | "sidebar"
  | "settings"
  | "thinking"
  | "message"
  | "floating"
  | "settings-slot"
  | "composer-toolbar"
  | "provider-form"
  | "account-menu";

export interface BridgeCallOptions {
  /**
   * Abort signal forwarded with the request. A disposal aborts in-flight host
   * RPCs instead of letting them run to completion behind a dead sandbox.
   */
  signal?: AbortSignal;
}

export type DecorationSlotName = "thinking" | "message";

export type SettingsSlotSection =
  | "account"
  | "agent-permissions"
  | "agent-subagent"
  | "lab"
  | "plugins"
  | "general"
  | "cache";

export type PluginCapabilityName =
  | "metrics:read"
  | "sessions:read"
  | "sessions:send"
  | "config:read"
  | "config:write"
  | "config:agent:write"
  | "ui:sidebar"
  | "ui:settings"
  | "ui:thinking"
  | "ui:message"
  | "ui:entry"
  | "ui:sidebar-nav"
  | "ui:main-area"
  | "ui:right-panel"
  | "ui:layout"
  | "ui:floating"
  | "ui:settings-slot"
  | "ui:composer-toolbar"
  | "ui:provider-form"
  | "ui:hud"
  | "sessions:approve"
  | "sessions:abort"
  | "sessions:history"
  | "sessions:media"
  | "attachments"
  | "browser:view"
  | "planner:run"
  | "handoff"
  | "models:read"
  | "models:write"
  | "commands"
  | "schedule:manage"
  | "recovery:manage"
  | "accounts:read"
  | "accounts:manage"
  | "mcp:probe"
  | "automation:hold"
  | "schedule:summary"
  | "automation:manage"
  | "workspace:read"
  | "extbridge:manage"
  | "storage"
  | "storage:blob"
  | "net:https"
  | `net:${string}`
  | `credentials:${string}`;

export type PluginExecutionMode = "inline" | "sandbox";

export interface SettingsSlotMountOptions {
  section: SettingsSlotSection;
}

export interface PluginPlatformLimitation {
  feature: "browser.view" | "window.popout" | "entry.nativeOverlay";
  capability: string;
  message: string;
}

export interface Disposable {
  dispose(): void;
}

/**
 * A plugin may return either a Disposable or a plain cleanup function. Both are
 * registered in the plugin scope, so a plugin that writes `return () => node.remove()`
 * is not forced to allocate a wrapper object.
 */
export type Cleanup = Disposable | (() => void);

export interface PluginIdentity {
  id: string;
  version: string;
  /** The plugin manifest API version, so a plugin can branch on the contract. */
  dataVersion: number;
  surface?: "host" | "popout";
  platformLimitations?: readonly PluginPlatformLimitation[];
}

export interface PluginThemeTokens {
  "--color-bg": string;
  "--color-bg-secondary": string;
  "--color-surface": string;
  "--color-surface-elevated": string;
  "--color-text": string;
  "--color-text-secondary": string;
  "--color-text-muted": string;
  "--color-line": string;
  "--color-border": string;
  "--color-hover": string;
  "--color-active": string;
  "--blue": string;
  "--color-accent": string;
  "--color-success": string;
  "--color-warning": string;
  "--color-danger": string;
  "--radius-sm": string;
  "--radius-md": string;
  "--radius-lg": string;
  "--shadow-sm": string;
  "--shadow-md": string;
  "--font-ui": string;
  "--font-mono": string;
  "--text-xs": string;
  "--text-sm": string;
  "--text-md": string;
  "--space-1": string;
  "--space-2": string;
  "--space-3": string;
  "--space-4": string;
  "--space-5": string;
  "--space-6": string;
  [token: string]: string;
}

export interface PluginTheme {
  scheme: "light" | "dark";
  tokens: PluginThemeTokens;
}

export type KitButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type KitButtonSize = "sm" | "md";
export type KitBadgeTone = "neutral" | "info" | "success" | "warning" | "danger";

export type KitElement<T extends HTMLElement = HTMLElement> = T & {
  dispose(): void;
};

export interface KitButtonOptions {
  label: string;
  variant?: KitButtonVariant;
  size?: KitButtonSize;
  disabled?: boolean;
  loading?: boolean;
  type?: "button" | "submit" | "reset";
  ariaLabel?: string;
  onClick?: (event: MouseEvent) => void | Promise<void>;
}

export interface KitInputOptions {
  value?: string;
  placeholder?: string;
  type?: string;
  disabled?: boolean;
  ariaLabel?: string;
  name?: string;
  min?: number | string;
  max?: number | string;
  step?: number | string;
  pattern?: string;
  required?: boolean;
  autocomplete?: string;
  onInput?: (value: string, event: Event) => void;
  onChange?: (value: string, event: Event) => void;
}

export interface KitSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface KitSelectOptions {
  value?: string;
  options: Array<KitSelectOption>;
  disabled?: boolean;
  required?: boolean;
  ariaLabel?: string;
  onChange?: (value: string, event: Event) => void;
}

export interface KitSwitchOptions {
  checked?: boolean;
  label?: string;
  description?: string;
  disabled?: boolean;
  ariaLabel?: string;
  onChange?: (checked: boolean, event: Event) => void;
}

export type KitSwitchElement = KitElement<HTMLDivElement> & {
  readonly checked: boolean;
  setChecked(next: boolean): void;
  readonly button: HTMLButtonElement;
};

export interface KitListOptions<T = unknown> {
  items: readonly T[];
  renderItem: (item: T, index: number) => HTMLElement | string;
  emptyText?: string;
}

export type KitListElement<T = unknown> = KitElement<HTMLDivElement> & {
  update(items: readonly T[]): void;
};

export interface KitDrawerOptions {
  title: string;
  content: HTMLElement | string;
  width?: number | string;
  container?: HTMLElement;
  onClose?: () => void;
}

export interface KitModalAction {
  label: string;
  variant?: KitButtonVariant;
  size?: KitButtonSize;
  disabled?: boolean;
  loading?: boolean;
  closeOnClick?: boolean;
  onClick?: (event: MouseEvent) => void | Promise<void>;
}

export interface KitModalOptions {
  title: string;
  content: HTMLElement | string;
  actions?: readonly KitModalAction[];
  container?: HTMLElement;
  onClose?: () => void;
}

export type KitOverlayElement = KitElement<HTMLDivElement> & {
  open(): void;
  close(): void;
  readonly isOpen: boolean;
};

export interface KitEmptyStateOptions {
  title: string;
  description?: string;
  action?: KitButtonOptions | HTMLElement;
}

export interface KitLoadingStateOptions {
  label?: string;
}

export interface KitCardOptions {
  title?: string;
  description?: string;
  body: HTMLElement | string;
  footer?: HTMLElement | string;
}

export interface KitBadgeOptions {
  label: string;
  tone?: KitBadgeTone;
}

export interface PluginUIKit {
  createButton(options: KitButtonOptions): KitElement<HTMLButtonElement>;
  createInput(options?: KitInputOptions): KitElement<HTMLInputElement>;
  createSelect(options: KitSelectOptions): KitElement<HTMLSelectElement>;
  createSwitch(options?: KitSwitchOptions): KitSwitchElement;
  createList<T>(options: KitListOptions<T>): KitListElement<T>;
  createDrawer(options: KitDrawerOptions): KitOverlayElement;
  createModal(options: KitModalOptions): KitOverlayElement;
  createEmptyState(options: KitEmptyStateOptions): KitElement<HTMLDivElement>;
  createLoadingState(options?: KitLoadingStateOptions): KitElement<HTMLDivElement>;
  createCard(options: KitCardOptions): KitElement<HTMLElement>;
  createBadge(options: KitBadgeOptions): KitElement<HTMLSpanElement>;
}

export interface PluginManifestCommand {
  id: string;
  title: string;
}

export interface PluginManifestEntry {
  id: string;
  title: string;
  slot: string;
  icon?: string;
}

export type PluginSettingsFieldType =
  | "string"
  | "number"
  | "boolean"
  | "select"
  | "textarea"
  | "secret";

export type PluginSettingsPropertyType =
  | "string"
  | "number"
  | "integer"
  | "boolean"
  | "select"
  | "textarea"
  | "secret";

export interface PluginSettingsFieldOption {
  value: string;
  label: string;
}

export interface PluginSettingsField {
  key: string;
  type: PluginSettingsFieldType;
  title?: string;
  label?: string;
  description?: string;
  help?: string;
  placeholder?: string;
  default?: string | number | boolean;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  pattern?: string;
  options?: Array<string | PluginSettingsFieldOption>;
}

export interface PluginSettingsProperty {
  type?: PluginSettingsPropertyType;
  title?: string;
  description?: string;
  help?: string;
  placeholder?: string;
  default?: string | number | boolean;
  enum?: Array<string | number | boolean>;
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  pattern?: string;
  format?: "password" | "textarea" | (string & {});
  options?: Array<string | PluginSettingsFieldOption>;
}

export interface PluginSettingsSchema {
  title?: string;
  description?: string;
  type?: "object";
  required?: string[];
  fields?: PluginSettingsField[];
  properties?: Record<string, PluginSettingsProperty>;
}

export interface PluginContributes {
  commands?: PluginManifestCommand[];
  entries?: PluginManifestEntry[];
  settingsSchema?: PluginSettingsSchema;
}

export type PluginActivationEvent =
  | "onStartup"
  | "onSettings"
  | `onCommand:${string}`
  | `onEntry:${string}`
  | `onSlot:${string}`;

/** One openable tab type. The same definition is injected into the session-info
 * "available" group, the right-panel empty list and the `+` menu. */
export interface EntryDefinition {
  /** Stable id inside the plugin; registering twice with one id replaces it. */
  id: string;
  /** Label shown in every official row this entry is cloned into. */
  title: string;
  /** Single SVG path (`d`, viewBox 0 0 24 24) drawn in the official icon slot. */
  icon?: string;
  open(): void | Promise<void>;
}

/** One row under the official "new chat" button. Requires ui:sidebar-nav. */
export interface SidebarNavDefinition {
  id: string;
  title: string;
  icon?: string;
  open(): void | Promise<void>;
}

export interface MainAreaDefinition {
  render(element: HTMLElement): Cleanup | void;
  /** "split" places the pane beside the native chat view; "page" replaces the main area while mounted. */
  mode?: "split" | "page";
  /** Initial split width in CSS pixels for the plugin's own side (split mode only). */
  width?: number;
  minWidth?: number;
  maxWidth?: number;
}

export interface MainAreaHandle extends Disposable {
  setWidth(px: number): void;
  width(): number;
}

export interface RightPanelDefinition {
  title: string;
  render(element: HTMLElement): Cleanup | void;
  width?: number;
}

export interface RightPanelHandle extends Disposable {
  open(): void;
  close(): void;
  readonly open_: boolean;
}

export interface SessionHistoryPage {
  sessionId: string;
  agentId: string;
  messages: Array<{ id: string; role: string; text: string; tool?: string; at?: string }>;
  approvals: Array<{ id: string; title: string; detail?: string; options?: Array<{ label: string; value: string }> }>;
  hasMore: boolean;
  nextBefore: number | null;
  pageSize: number;
}

export interface AttachmentPick {
  path: string;
  name: string;
}

export interface BrowserViewBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  visible: boolean;
}

export interface BrowserView {
  readonly id: string;
  readonly url: string;
  navigate(url: string): Promise<void>;
  back(): Promise<boolean>;
  forward(): Promise<boolean>;
  reload(): Promise<void>;
  openExternal(): Promise<void>;
  setBounds(bounds: BrowserViewBounds): Promise<void>;
  show(bounds: BrowserViewBounds): Promise<void>;
  hide(): Promise<void>;
  extract(): Promise<string>;
  /**
   * Runs a site adapter (a function body this plugin writes) against its own
   * page. The answer is bounded JSON; an adapter that throws fails the call
   * instead of returning a partial result.
   */
  adapter<T = unknown>(source: string, args?: unknown): Promise<T>;
  onNavigate?(listener: (url: string) => void): Disposable;
  close(): Promise<void>;
}

export interface PlannerOptions {
  context?: boolean;
  skills?: boolean;
  tools?: boolean;
  readOnly?: boolean;
  effort?: string;
}

export interface PlannerThread {
  id: string;
  title: string;
  model: string;
  status: string;
  revision: number;
  messages: Array<{ id: string; role: string; text: string; at?: string; reasoning?: string; truncated?: boolean; failed?: boolean }>;
  options?: PlannerOptions;
  preset?: string;
  workspace?: string;
  approval?: { id: string; title: string; detail?: string };
  error?: string;
  canContinue?: boolean;
}

export interface HandoffPreview {
  targetId: string;
  mode: "inherit" | "normal" | "plan" | "tower";
  text: string;
  bytes: number;
  newSession: boolean;
  /** Present for a new session only: the directory it would be created in. */
  cwd?: string;
  /** Present for a new session only: the model its first turn would run on. */
  model?: string;
  thinking?: string;
  /** Present for a new session only. */
  title?: string;
}

export interface HandoffInput {
  targetId?: string;
  text: string;
  mode?: string;
  cwd?: string;
  model?: string;
  thinking?: string;
  title?: string;
}

export interface HandoffResult {
  sessionId: string;
  /** False when the handoff went into an existing session. */
  created?: boolean;
}

export interface CommandInfo {
  name: string;
  pluginId: string;
  pluginName: string;
  title?: string;
}

export interface BlockInfo {
  /** Stable key for the decorated block; a plugin must not use it as text. */
  key: string;
  role?: string;
  slot: DecorationSlotName;
  /** Whether the host currently shows the block's body (a collapsed thinking
   * block is not read and not translated). */
  open: boolean;
  /** Whether the host is still appending to this block. A streaming block is
   * translated on a stable prefix and settled on the final content. */
  streaming: boolean;
  /** Monotonic content revision: incremented by host mutations in the block,
   * never by the decorator's own nodes (mark those `data-ekdp-owned`). */
  revision: number;
}

/**
 * A decorator may return an optional update channel. The hub calls `update` for
 * the same element instead of re-running the decorator on every host change, so
 * a block that streams does not rebuild its UI; `dispose` still releases just
 * this block. A decorator that returns nothing or a plain cleanup keeps working.
 */
export interface DecorationHandle extends Disposable {
  update?(info: BlockInfo): void;
}

export interface ProxyResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  url: string;
  redirectTo?: string;
}

export interface ProxyRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  /**
   * A credential name from `credentials:<name>`. The core injects the plaintext
   * into the outbound request; the plugin never sees the value.
   */
  credential?: string;
  credentialHeader?: string;
  credentialPrefix?: string;
}

export interface PluginBlobMeta {
  id: string;
  name: string;
  contentType: string;
  size: number;
  sha256: string;
  createdAt: string;
}

export interface PluginBlobData extends PluginBlobMeta {
  dataBase64: string;
}

export interface PluginBlobListResult {
  items: PluginBlobMeta[];
  totalBytes: number;
  quotaBytes: number;
  maxCount?: number;
}

export interface PluginNetDownloadInit {
  name?: string;
  contentType?: string;
  headers?: Record<string, string>;
  credential?: string;
  credentialHeader?: string;
  credentialPrefix?: string;
}

export interface PluginNetDownloadResult {
  status: number;
  headers: Record<string, string>;
  url: string;
  redirectTo?: string;
  blob?: PluginBlobMeta | null;
}

export interface SessionWatchOptions {
  agentIds?: string[];
}

export interface SessionPromptsInput {
  id: string;
}

export interface SessionWaitInput {
  id: string;
  timeoutMs?: number;
}

export interface SessionContinueInput {
  id: string;
}

export interface TaskWatchOptions {
  agentId?: string;
  sinceOffset?: number;
  tailBytes?: number;
}

export interface TaskUnwatchOptions {
  agentId?: string;
}

export interface TaskWatchResult {
  watching: boolean;
  sessionId: string;
  agentId: string;
  taskId: string;
  task?: unknown;
}

export type PluginHostInfo = {
  readonly version: string;
  readonly features: readonly string[];
};

export interface HudBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ResizeHudOptions {
  width?: number;
  collapsed?: boolean;
}

export interface ResizeHudResult {
  height: number;
  width?: number;
  bounds?: HudBounds;
}

export interface PluginContext {
  plugin: PluginIdentity;
  readonly host?: PluginHostInfo;
  redact?: PluginRedactor;
  core: { request<T = unknown>(action: string, params?: unknown): Promise<T> };
  /**
   * The session the host currently shows, or "" when it has none. Only the id is
   * exposed: counters are read through metrics:read, and the transcript still
   * requires sessions:read. Use it to pick which session's metrics to ask for.
   */
  activeSessionId(): string;
  events: { on(name: string, listener: (payload: unknown) => void): Disposable };
  ui: {
    mount(slot: "settings-slot", render: (element: HTMLElement) => Cleanup | void, options?: SettingsSlotMountOptions): Disposable;
    mount(slot: SlotName, render: (element: HTMLElement) => Cleanup | void, options?: SettingsSlotMountOptions): Disposable;
    mountSettingsSlot(section: SettingsSlotSection, render: (element: HTMLElement) => Cleanup | void): Disposable;
    decorate(
      target: DecorationSlotName,
      decorator: (block: HTMLElement, info: BlockInfo) => Cleanup | DecorationHandle | void,
      options?: { includeEnhanced?: boolean },
    ): Disposable;
    theme(): PluginTheme;
    onThemeChange?(listener: (theme: PluginTheme) => void): Disposable;
    kit: PluginUIKit;
    pickDirectory?(options?: { title?: string; defaultPath?: string }): Promise<string | null>;
    openSettings?(tab?: string): Promise<void>;
    openHud?(): Promise<void>;
    closeHud?(): Promise<void>;
    setAlwaysOnTop?(pinned: boolean): Promise<boolean>;
    getAlwaysOnTop?(): Promise<boolean>;
    resizeHud?(height: number, options?: ResizeHudOptions): Promise<ResizeHudResult | void>;
  };
  net: {
    fetch(url: string, init?: ProxyRequestInit, callOptions?: BridgeCallOptions): Promise<ProxyResponse>;
    download?(url: string, init?: PluginNetDownloadInit, callOptions?: BridgeCallOptions): Promise<PluginNetDownloadResult>;
  };
  storage: {
    get<T = unknown>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<void>;
    delete(key: string): Promise<void>;
    list(prefix?: string): Promise<string[]>;
    claimLease?(key: string, owner: string, ttlMs: number): Promise<{ acquired: boolean; owner?: string; expiresAt?: number }>;
    renewLease?(key: string, owner: string, ttlMs: number): Promise<{ renewed: boolean; owner?: string; expiresAt?: number }>;
    releaseLease?(key: string, owner: string): Promise<{ released: boolean; owner?: string; expiresAt?: number }>;
    compareAndSet?<T = unknown>(key: string, expected: unknown, value: unknown): Promise<{ swapped: boolean; found: boolean; current?: T }>;
    blobs?: {
      put(input: { name: string; contentType: string; dataBase64: string }): Promise<PluginBlobMeta>;
      get(id: string): Promise<PluginBlobData>;
      delete(id: string): Promise<{ deleted: boolean }>;
      list(prefix?: string): Promise<PluginBlobListResult>;
      importZip(input: { dataBase64: string; prefix?: string }): Promise<{ items: PluginBlobMeta[]; totalBytes: number; quotaBytes: number }>;
    };
  };
  log(level: "info" | "warn" | "error", message: string): void;
  /** Read static files bundled under the plugin's own `assets/` directory on demand. */
  assets?: {
    readText(path: string, callOptions?: BridgeCallOptions): Promise<string>;
    readDataURL(path: string, mimeType: string, callOptions?: BridgeCallOptions): Promise<string>;
  };
  /** Register a teardown that runs when the plugin is disabled or the host closes. */
  onDispose(cleanup: () => void): void;

  // --- API v2, privileged -------------------------------------------------
  /** Right-panel "openable" list, empty right-panel list and `+` menu entry. Requires ui:entry. */
  entry?: { add(definition: EntryDefinition): Disposable };
  /** A row under the official sidebar "new chat" button. Requires ui:sidebar-nav. */
  sidebarNav?: { add(definition: SidebarNavDefinition): Disposable };
  /** A container beside the native chat view, with a resizable split. */
  mainArea?: { mount(definition: MainAreaDefinition): MainAreaHandle };
  /** A dynamic right-panel tab with a close button. */
  rightPanel?: { mount(definition: RightPanelDefinition): RightPanelHandle };
  window?: {
    popout(): Promise<void>;
    close(): Promise<void>;
    openHud?(): Promise<void>;
    closeHud?(): Promise<void>;
    setAlwaysOnTop?(pinned: boolean): Promise<boolean>;
    getAlwaysOnTop?(): Promise<boolean>;
    resizeHud?(height: number, options?: ResizeHudOptions): Promise<ResizeHudResult | void>;
  };
  layout?: { acquireSidebarCollapse(): Disposable };
  workspace?: {
    worktrees(input: { path: string; includeStatus?: boolean }): Promise<unknown>;
    conflicts(input: { sessions: Array<{ id: string; title?: string; cwd: string }> }): Promise<unknown>;
  };
  sessions?: {
    approve(input: { id: string; interactionId: string; value: unknown }): Promise<unknown>;
    abort(id: string): Promise<unknown>;
    open(id: string): Promise<void>;
    /** Open alongside the current conversation when the host's split view is enabled. */
    openBeside?(id: string): Promise<void>;
    activeId?(): string;
    history(input: { id: string; beforeOrdinal?: number; pageSize?: number; agentId?: string }): Promise<SessionHistoryPage>;
    /**
     * Holds one reference to a session's event stream; every call needs exactly
     * one `unwatch`. The core opens the official subscription for the first
     * holder and closes it when the last one releases. Requires sessions:read.
     */
    watch(id: string, options?: SessionWatchOptions): Promise<{ watching: boolean; sessionId: string }>;
    unwatch(id: string, options?: SessionWatchOptions): Promise<{ watching: boolean; sessionId: string }>;
    prompts(input?: SessionPromptsInput): Promise<unknown>;
    wait(input: SessionWaitInput): Promise<unknown>;
    continue(input: SessionContinueInput): Promise<unknown>;
  };
  tools?: {
    list(input?: { id?: string; sessionId?: string }): Promise<unknown>;
  };
  mcp?: {
    servers(input?: { cwd?: string; id?: string; sessionId?: string }): Promise<unknown>;
    test(input: { name: string; cwd?: string }): Promise<unknown>;
  };
  tasks?: {
    list(input: { id: string; status?: string }): Promise<unknown>;
    /**
     * Holds one reference to a task's output stream; every call needs one
     * `unwatch` (remaining references are also released when the plugin is
     * deactivated). Requires sessions:read.
     */
    watch(sessionId: string, taskId: string, options?: TaskWatchOptions): Promise<TaskWatchResult>;
    unwatch(sessionId: string, taskId: string, options?: TaskUnwatchOptions): Promise<TaskWatchResult>;
    stop(input: { id: string; taskId: string; agentId?: string }): Promise<unknown>;
  };
  attachments?: {
    pick(): Promise<{ files: AttachmentPick[]; batch: string }>;
    /** Stages picked or dropped files; the returned batch is released with `send`. */
    stage(files: ArrayLike<File>): Promise<{ files: AttachmentPick[]; batch: string }>;
    /** The full drop handler: refuses the browser default, then stages. */
    stageFromDrop(event: DragEvent): Promise<{ files: AttachmentPick[]; batch: string }>;
    release(batch: string): Promise<{ released: boolean }>;
    send(input: { id: string; text: string; paths: string[]; mode?: "normal" | "plan" | "tower" | "inherit"; batch?: string }): Promise<unknown>;
  };
  browser?: {
    open(viewId: string, url: string): Promise<BrowserView>;
  };
  planner?: {
    threads(): Promise<PlannerThread[]>;
    models(): Promise<Array<{ id: string; name: string; providerId?: string; support_efforts?: string[] }>>;
    create(input: { title?: string; model: string; preset?: string; sourceSessionId?: string; options?: PlannerOptions }): Promise<PlannerThread>;
    get(id: string): Promise<PlannerThread>;
    configure(id: string, input: { model: string; preset?: string; options?: PlannerOptions }): Promise<PlannerThread>;
    rename(id: string, title: string): Promise<PlannerThread>;
    send(id: string, text: string, sourceSessionId?: string, revision?: number): Promise<PlannerThread>;
    retry(id: string, revision: number): Promise<PlannerThread>;
    stop(id: string): Promise<PlannerThread>;
    approve(id: string, approvalId: string, allow: boolean): Promise<PlannerThread>;
    remove(id: string): Promise<unknown>;
  };
  handoff?: {
    /**
     * `cwd`, `model`, `thinking` and `title` apply only to a new session.
     * Explicit `thinking` must appear in the chosen model's `support_efforts`.
     */
    preview(input: HandoffInput): Promise<HandoffPreview>;
    commit(input: HandoffInput): Promise<HandoffResult>;
  };
  models?: {
    list(): Promise<Array<{
      id: string;
      name: string;
      provider?: string;
      model?: string;
      capabilities?: string[];
      support_efforts?: string[];
      adaptive_thinking?: boolean;
      max_context_size?: number;
    }>>;
  };
  commands?: {
    /**
     * Registers a command. `run` is the body this plugin's own renderer executes
     * when any plugin invokes it through `ctx.commands.invoke`; the core decides
     * ownership and authorization, and the body dies with the plugin.
     */
    register(name: string, input?: { title?: string; run?: (args: unknown) => unknown }): Promise<CommandInfo>;
    unregister(name: string): Promise<boolean>;
    list(): Promise<CommandInfo[]>;
    invoke(name: string, args?: unknown): Promise<unknown>;
  };
}

export interface PluginModule {
  activate(context: PluginContext): void | Cleanup | { status?: string } | Promise<void | Cleanup | { status?: string }>;
}

export interface SettingsModule {
  renderSettings(context: PluginContext, element: HTMLElement): void | Cleanup | Promise<void | Cleanup>;
}

export class PluginError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "PluginError";
    this.status = status;
    this.code = code;
  }
}

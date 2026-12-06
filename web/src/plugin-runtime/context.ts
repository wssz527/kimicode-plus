import type {
  BrowserViewBounds,
  BridgeCallOptions,
  Cleanup,
  Disposable,
  EntryDefinition,
  MainAreaDefinition,
  MainAreaHandle,
  RightPanelDefinition,
  RightPanelHandle,
  SettingsSlotSection,
  SidebarNavDefinition,
} from "../plugin-sdk/index.js";

export * from "../plugin-sdk/index.js";
export type { HudBounds, PluginHostInfo, ResizeHudResult } from "../plugin-sdk/index.js";

/**
 * Host-owned v2 surfaces. The renderer implements these; the runtime only
 * enforces grants, ownership and disposal, so a plugin cannot reach the host
 * DOM beyond the container it is given.
 */
export interface EntryMountHost {
  register(pluginId: string, definition: EntryDefinition): Disposable;
}

export interface SidebarNavHost {
  register(pluginId: string, definition: SidebarNavDefinition): Disposable;
}

export interface MainAreaHost {
  mount(pluginId: string, definition: MainAreaDefinition): MainAreaHandle;
}

export interface RightPanelHost {
  mount(pluginId: string, definition: RightPanelDefinition): RightPanelHandle;
}

export interface LayoutHost {
  /** Returns a release handle; calling it drops one reference only. */
  acquireSidebarCollapse(pluginId: string): Disposable;
}

export interface SettingsSlotHost {
  mount(
    pluginId: string,
    section: SettingsSlotSection,
    render: (element: HTMLElement) => Cleanup | void,
  ): Disposable;
}

export interface BrowserHost {
  open(pluginId: string, viewId: string, url: string): Promise<void | (() => Promise<void>)>;
  navigate(pluginId: string, viewId: string, url: string): Promise<void>;
  history(pluginId: string, viewId: string, action: "back" | "forward" | "reload"): Promise<boolean>;
  external(pluginId: string, viewId: string): Promise<void>;
  bounds(pluginId: string, viewId: string, bounds: BrowserViewBounds): Promise<void>;
  extract(pluginId: string, viewId: string): Promise<string>;
  /** Executes an authorized site adapter in the plugin's own view. */
  adapter(pluginId: string, viewId: string, adapter: { source: string; args: unknown }): Promise<unknown>;
  onNavigate?(pluginId: string, viewId: string, listener: (url: string) => void): () => void;
  close(pluginId: string, viewId: string): Promise<void>;
}

/**
 * The slice of an element a slot mount point needs. Narrowing it here keeps the
 * runtime testable without a browser DOM and documents that a mount point cannot
 * read or mutate the host beyond appending its own container.
 */
export interface SlotElement {
  ownerDocument: { createElement(tag: string): HTMLElement };
  append(child: HTMLElement): void;
}

export type RuntimeRequest = (
  path: string,
  body: unknown,
  callOptions?: BridgeCallOptions,
) => Promise<unknown>;

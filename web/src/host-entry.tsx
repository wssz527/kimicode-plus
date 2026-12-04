import { createRoot } from "react-dom/client";
import { useMemo, type ReactNode } from "react";
import { connectHostTransport, type CoreTransport } from "./api";
import { normalizeColorScheme, rewriteAssetURLs } from "./lib/embed";
import { createCoreTransport, createEventChannel, createNativeHost, HostScopeContext, type NativeHost, type HostScopeValue } from "./native";
import { AuthProvider } from "./auth";
import { SettingsWindow } from "./components/SettingsSurface";
import { LabSettingsSection, PluginsSettingsSection } from "./components/OfficialSettingsSections";
import { SessionGrid } from "./components/SessionGrid";
import "./styles/base.css";
import "./styles/components.css";
import "./styles/app.css";
import "./styles/pages.css";
import "./styles/theme.css";
import "./styles/surfaces.css";
import "./styles/plugin-surfaces.css";
import "./plugin-runtime/ui/kit.css";
import kitStylesRaw from "./plugin-runtime/ui/kit.css?raw";
import { defaultTheme } from "./plugin-runtime/runtime";
import {
  ensureUIKitStyles as ensureKitStylesInternal,
  KIT_STYLE_ATTRIBUTE,
  type UIKitStylesHandle,
  type UIKitStylesOptions,
} from "./plugin-runtime/ui/kit";

export const UI_KIT_STYLES: string = kitStylesRaw;
export { KIT_STYLE_ATTRIBUTE };
export type { UIKitStylesHandle, UIKitStylesOptions };

export function ensureUIKitStyles(
  target?: Document | ShadowRoot | null,
  options: UIKitStylesOptions = {},
): UIKitStylesHandle {
  return ensureKitStylesInternal(target, {
    cssText: options.cssText ?? UI_KIT_STYLES,
    theme: options.theme ?? defaultTheme,
  });
}

export { createCoreTransport, createEventChannel, createNativeHost };
// The plugin runtime has exactly one implementation, exported here so the
// renderer loads it instead of shipping a copy.
export {
  createPluginRuntime,
  createSandboxPluginModule,
  DARK_THEME_TOKENS,
  defaultTheme,
  ensureFloatingLayer,
  LIGHT_THEME_TOKENS,
  SETTINGS_SLOT_SECTIONS,
  shouldActivateOnStartup,
} from "./plugin-runtime/runtime";
export type { SandboxPluginModuleMeta } from "./plugin-runtime/runtime";
export {
  buildSandboxSrcdoc,
  mountSandboxFrame,
  SANDBOX_ATTR,
  SANDBOX_CSP,
} from "./plugin-runtime/sandbox";
export type {
  SandboxFrameHandle,
  SandboxFrameOptions,
  SandboxSlot,
  SandboxSrcdocOptions,
} from "./plugin-runtime/sandbox";
export {
  createFaultBreaker,
  DEFAULT_FAULT_LIMIT,
  DEFAULT_FAULT_WINDOW_MS,
  isPassiveRefusal,
  PASSIVE_REFUSAL_CODES,
  PluginFaultBreaker,
} from "./plugin-runtime/fault-breaker";
export type { FaultBreakerOptions, FaultDecision } from "./plugin-runtime/fault-breaker";
export { createUIKit } from "./plugin-runtime/ui/kit";
export { createSchemaSettingsModule, renderSchemaSettings } from "./plugin-runtime/schema-settings";
export { createEntryMountManager, mountMainAreaSurface } from "./plugin-runtime/entries";
export type { EntryMountManager, EntryPlan, EntrySurfaceGates, MainAreaMountOptions, SidebarNavPlan } from "./plugin-runtime/entries";
export {
  createDOMContractState,
  detectSidebarMode,
  evaluateDOMContracts,
  findAccountMenuAnchor,
  findChatHeaderTail,
  findComposerToolbarAnchor,
  findOfficialSettingsPanel,
  findOfficialSettingsSection,
  findOfficialSettingsTab,
  findProviderFormAnchor,
  findRightPanelContainers,
  findSessionInfoAside,
  findSessionInfoAvailableContainers,
  findSessionInfoKeepAliveAnchor,
  findSettingsDialogParts,
  findSidebarFooter,
  findSidebarNewChatButtons,
  findSidebarToggleButton,
  hasActiveSettingsSubpage,
  isOfficialSettingsTabSelected,
  resolveOfficialTexts,
  resolveSettingsSlotTarget,
} from "./plugin-runtime/contracts";
export type {
  ContractProbeStatus,
  DOMContractEvaluation,
  DOMContractProbe,
  DOMContractState,
  OfficialSettingsTabKey,
  SettingsDialogParts,
  SettingsSlotTarget,
} from "./plugin-runtime/contracts";
export { loadModule as loadPluginModule, entryPath as pluginEntryPath } from "./plugin-runtime/loader";
export {
  ALLOWED_SCHEDULER_NOTIFY_EVENTS,
  dispatchSchedulerNotification,
  isOfficialNotificationEnabled,
  isOfficialNotificationSoundEnabled,
  shouldDispatchSchedulerNotification,
} from "./plugin-runtime/scheduler-notify";
export type { SchedulerNotificationPayload, SchedulerNotifyEnv } from "./plugin-runtime/scheduler-notify";
export type { ActivePlugin, PluginRuntime } from "./plugin-runtime/runtime";
import "./styles/workbench.css";

function HostScopeProvider({ host, children }: { host: NativeHost | null; children: ReactNode }) {
  const value = useMemo<HostScopeValue>(() => ({ host }), [host]);
  return <HostScopeContext.Provider value={value}>{children}</HostScopeContext.Provider>;
}

export interface EnhancementHandle {
  updateContext: (context?: unknown) => void;
  unmount: () => void;
}

const mounts = new WeakMap<HTMLElement, EnhancementHandle>();

/**
 * The core transport behind `api.ts` is process-wide, so two mounts share it.
 * Reference counting keeps the last unmount from detaching a transport that a
 * still-open mount depends on.
 */
let transportMounts = 0;

function acquireTransport(transport: CoreTransport, permissions: string[]): () => void {
  transportMounts += 1;
  connectHostTransport(transport, permissions);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    transportMounts -= 1;
    if (transportMounts <= 0) {
      transportMounts = 0;
      connectHostTransport(null);
    }
  };
}

/**
 * Resolve the theme onto the surface root. A Shadow DOM surface that kept
 * "system" would apply the light `--paper` fallback for the frame before the
 * host stylesheet resolves it, which reads as a white flash inside a dark host.
 * The media query is resolved here and watched, so the surface is dark from the
 * first paint; `dispose()` removes the listener and the observer.
 */
function watchColorScheme(
  container: HTMLElement,
  document: Document,
  explicit: string | undefined,
): () => void {
  const query = typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;
  const syncTheme = () => {
    const scheme = normalizeColorScheme(
      explicit ?? document.documentElement.dataset.colorScheme ?? document.documentElement.dataset.theme,
    );
    container.dataset.colorScheme = scheme === "system"
      ? (query?.matches === true ? "dark" : "light")
      : scheme;
  };
  syncTheme();
  const onChange = () => syncTheme();
  if (query) {
    if (typeof query.addEventListener === "function") query.addEventListener("change", onChange);
    else query.addListener?.(onChange);
  }
  const observer = new MutationObserver(syncTheme);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-color-scheme", "data-theme"] });
  return () => {
    observer.disconnect();
    if (!query) return;
    if (typeof query.removeEventListener === "function") query.removeEventListener("change", onChange);
    else query.removeListener?.(onChange);
  };
}

export type SurfaceName =
  | "sessions"
  | "settings"
  | "settings-plugins"
  | "settings-lab";
export interface SurfaceMountOptions {
  host: NativeHost;
  stylesheetURL: string;
  stylesheetText?: string;
  assetBaseURL?: string;
  colorScheme?: string;
  initialExtraIds?: string[];
  onNativeRestore?: () => void;
}

const SETTINGS_PERMISSIONS = ["core:read", "settings:write", "models:read", "usage:read", "usage:write", "plugins:read", "plugins:write", "credentials:read", "credentials:write", "update:read", "update:write"];

export function mountSurface(element: HTMLElement, surface: SurfaceName, options: SurfaceMountOptions): EnhancementHandle {
  mounts.get(element)?.unmount();
  const shadow = element.shadowRoot ?? element.attachShadow({ mode: "open" });
  shadow.replaceChildren();
  const styles = createStyles(options);
  const shadowKitStyles = options.stylesheetText?.includes(".ekdp-kit-btn")
    ? null
    : ensureUIKitStyles(shadow);
  const container = document.createElement("div");
  container.className = `ekd-root ekd-surface ekd-surface-${surface}`;
  const releaseTheme = watchColorScheme(container, element.ownerDocument, options.colorScheme);
  shadow.append(styles, container);
  if (surface === "sessions") element.setAttribute("data-ekdp-thinking-root", "");
  const needsSettingsTransport = surface === "settings" || surface.startsWith("settings-");
  const releaseTransport = needsSettingsTransport
    ? acquireTransport(createCoreTransport(options.host), SETTINGS_PERMISSIONS)
    : null;
  const root = createRoot(container);
  const wrap = (children: React.ReactNode) => <HostScopeProvider host={options.host}>{children}</HostScopeProvider>;
  if (surface === "sessions") {
    root.render(wrap(<SessionGrid host={options.host} initialExtraIds={options.initialExtraIds ?? []} onNativeRestore={options.onNativeRestore ?? (() => options.host.close())} />));
  } else if (surface === "settings-plugins") {
    root.render(wrap(<PluginsSettingsSection host={options.host} />));
  } else if (surface === "settings-lab") {
    root.render(wrap(<LabSettingsSection host={options.host} />));
  } else {
    root.render(wrap(<AuthProvider><SettingsWindow host={options.host} /></AuthProvider>));
  }
  let mounted = true;
  const handle: EnhancementHandle = {
    updateContext: () => {},
    unmount: () => {
      if (!mounted) return;
      mounted = false;
      if (surface === "sessions") element.removeAttribute("data-ekdp-thinking-root");
      releaseTheme();
      root.unmount();
      container.remove();
      styles.remove();
      shadowKitStyles?.dispose();
      if (mounts.get(element) === handle) mounts.delete(element);
      releaseTransport?.();
    },
  };
  mounts.set(element, handle);
  return handle;
}

function createStyles(options: Pick<SurfaceMountOptions, "stylesheetURL" | "stylesheetText" | "assetBaseURL">): HTMLElement {
  if (options.stylesheetText) {
    const inline = document.createElement("style");
    inline.textContent = rewriteAssetURLs(options.stylesheetText, options.assetBaseURL);
    return inline;
  }
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = options.stylesheetURL;
  return link;
}

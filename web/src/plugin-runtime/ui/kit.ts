import {
  PluginError,
  type Disposable,
  type KitBadgeOptions,
  type KitButtonOptions,
  type KitCardOptions,
  type KitDrawerOptions,
  type KitElement,
  type KitEmptyStateOptions,
  type KitInputOptions,
  type KitListElement,
  type KitListOptions,
  type KitLoadingStateOptions,
  type KitModalAction,
  type KitModalOptions,
  type KitOverlayElement,
  type KitSelectOptions,
  type KitSwitchElement,
  type KitSwitchOptions,
  type PluginTheme,
  type PluginUIKit,
} from "../context.js";

export const KIT_STYLE_ATTRIBUTE = "data-ekd-kit-styles";

export const DEFAULT_KIT_STYLES = `
:root,.ekd-root,[data-ekdp-scheme="light"]{
  --ekdp-bg:var(--color-bg,#ffffff);
  --ekdp-bg-secondary:var(--color-bg-secondary,var(--panel,#f5f5f5));
  --ekdp-surface:var(--color-surface,#ffffff);
  --ekdp-surface-elevated:var(--color-surface-elevated,#ffffff);
  --ekdp-text:var(--color-text,rgba(0,0,0,0.9));
  --ekdp-text-secondary:var(--color-text-secondary,#626262);
  --ekdp-text-muted:var(--color-text-muted,#686868);
  --ekdp-line:var(--color-line,rgba(0,0,0,0.12));
  --ekdp-border:var(--color-border,var(--color-line,rgba(0,0,0,0.16)));
  --ekdp-hover:var(--color-hover,rgba(0,0,0,0.05));
  --ekdp-active:var(--color-active,rgba(0,0,0,0.09));
  --ekdp-accent:var(--color-accent,var(--blue,#1783ff));
  --ekdp-success:var(--color-success,#27865a);
  --ekdp-warning:var(--color-warning,#b4761f);
  --ekdp-danger:var(--color-danger,#c64b52);
  --ekdp-radius-sm:var(--radius-sm,6px);
  --ekdp-radius-md:var(--radius-md,8px);
  --ekdp-radius-lg:var(--radius-lg,12px);
  --ekdp-shadow-sm:var(--shadow-sm,0 1px 2px rgba(0,0,0,0.06));
  --ekdp-shadow-md:var(--shadow-md,0 8px 24px rgba(0,0,0,0.12));
  --ekdp-font-ui:var(--font-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,"PingFang SC",sans-serif);
  --ekdp-font-mono:var(--font-mono,ui-monospace,"SF Mono",Menlo,Consolas,monospace);
  --ekdp-text-xs:var(--text-xs,11px);
  --ekdp-text-sm:var(--text-sm,12.5px);
  --ekdp-text-md:var(--text-md,14px);
  --ekdp-space-1:var(--space-1,4px);
  --ekdp-space-2:var(--space-2,8px);
  --ekdp-space-3:var(--space-3,12px);
  --ekdp-space-4:var(--space-4,16px);
  --ekdp-space-5:var(--space-5,20px);
  --ekdp-space-6:var(--space-6,24px);
}
html[data-color-scheme="dark"],html[data-color-scheme="dark"] .ekd-root,.ekd-root[data-color-scheme="dark"],[data-ekdp-scheme="dark"]{
  --ekdp-bg:var(--color-bg,#121212);
  --ekdp-bg-secondary:var(--color-bg-secondary,var(--panel2,#1a1a1a));
  --ekdp-surface:var(--color-surface,var(--panel,#1b1b1b));
  --ekdp-surface-elevated:var(--color-surface-elevated,#242424);
  --ekdp-text:var(--color-text,rgba(255,255,255,0.88));
  --ekdp-text-secondary:var(--color-text-secondary,#b4b4b4);
  --ekdp-text-muted:var(--color-text-muted,#8f8f8f);
  --ekdp-line:var(--color-line,rgba(255,255,255,0.12));
  --ekdp-border:var(--color-border,var(--color-line,rgba(255,255,255,0.16)));
  --ekdp-hover:var(--color-hover,rgba(255,255,255,0.06));
  --ekdp-active:var(--color-active,rgba(255,255,255,0.11));
  --ekdp-accent:var(--color-accent,var(--blue,#1a88ff));
  --ekdp-success:var(--color-success,#67ca8c);
  --ekdp-warning:var(--color-warning,#e3b654);
  --ekdp-danger:var(--color-danger,#ff8a8c);
  --ekdp-shadow-sm:var(--shadow-sm,0 1px 2px rgba(0,0,0,0.28));
  --ekdp-shadow-md:var(--shadow-md,0 12px 32px rgba(0,0,0,0.45));
}
.ekdp-kit-btn{display:inline-flex;align-items:center;justify-content:center;gap:var(--ekdp-space-1);border:1px solid var(--ekdp-border);border-radius:var(--ekdp-radius-md);background:var(--ekdp-surface);color:var(--ekdp-text);font-family:var(--ekdp-font-ui);font-weight:500;line-height:1;cursor:pointer;white-space:nowrap;box-sizing:border-box}
.ekdp-kit-btn--sm{height:28px;padding:0 10px;font-size:var(--ekdp-text-xs);border-radius:var(--ekdp-radius-sm)}
.ekdp-kit-btn--md{height:32px;padding:0 12px;font-size:var(--ekdp-text-sm)}
.ekdp-kit-btn--primary{border-color:transparent;background:var(--ekdp-accent);color:#fff}
.ekdp-kit-btn--ghost{border-color:transparent;background:transparent;color:var(--ekdp-text-secondary)}
.ekdp-kit-btn--danger{border-color:color-mix(in srgb,var(--ekdp-danger) 42%,transparent);background:color-mix(in srgb,var(--ekdp-danger) 12%,transparent);color:var(--ekdp-danger)}
.ekdp-kit-input,.ekdp-kit-select{height:32px;padding:0 10px;border:1px solid var(--ekdp-border);border-radius:var(--ekdp-radius-md);background:var(--ekdp-bg);color:var(--ekdp-text);font-family:var(--ekdp-font-ui);font-size:var(--ekdp-text-sm);box-sizing:border-box;width:100%}
.ekdp-kit-textarea{height:auto;min-height:76px;padding:8px 10px;resize:vertical;line-height:1.5}
.ekdp-kit-card{display:flex;flex-direction:column;border:1px solid var(--ekdp-line);border-radius:var(--ekdp-radius-lg);background:var(--ekdp-surface);box-shadow:var(--ekdp-shadow-sm);font-family:var(--ekdp-font-ui);overflow:hidden}
.ekdp-kit-badge{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:999px;font-family:var(--ekdp-font-ui);font-size:var(--ekdp-text-xs);font-weight:500}
.ekdp-kit-overlay{position:fixed;inset:0;z-index:9500;display:flex;background:rgba(0,0,0,0.36);pointer-events:auto;font-family:var(--ekdp-font-ui)}
.ekdp-kit-overlay.is-contained{position:absolute;z-index:100}
.ekdp-kit-overlay-host{position:fixed;inset:0;pointer-events:auto}
.ekdp-kit-drawer-backdrop{justify-content:flex-end;align-items:stretch}
.ekdp-kit-drawer{display:flex;flex-direction:column;width:380px;max-width:min(92vw,480px);height:100%;background:var(--ekdp-surface-elevated);color:var(--ekdp-text);border-left:1px solid var(--ekdp-border);box-shadow:var(--ekdp-shadow-md)}
.ekdp-kit-modal-backdrop{align-items:center;justify-content:center;padding:var(--ekdp-space-4)}
.ekdp-kit-modal{display:flex;flex-direction:column;width:440px;max-width:min(92vw,560px);max-height:84vh;border:1px solid var(--ekdp-border);border-radius:var(--ekdp-radius-lg);background:var(--ekdp-surface-elevated);color:var(--ekdp-text);box-shadow:var(--ekdp-shadow-md);overflow:hidden}
.ekdp-kit-field-required{margin-left:3px;color:var(--ekdp-danger)}
#ekdp-floating-layer,.ekdp-floating-layer{position:fixed;inset:0;pointer-events:none;z-index:9000}
.ekdp-slot-floating{pointer-events:auto}
.ekdp-slot-composer-toolbar{display:inline-flex;flex-direction:row;align-items:center;gap:var(--ekdp-space-1)}
`.trim();

export interface UIKitStylesOptions {
  cssText?: string;
  theme?: () => PluginTheme;
}

export interface UIKitStylesHandle extends Disposable {
  syncTheme(): void;
}

interface ManagedStyleRecord {
  styleEl: HTMLStyleElement;
  refs: number;
  baseCss: string;
  theme?: () => PluginTheme;
  syncTheme: () => void;
  stopWatch: () => void;
}

const managedStyles = new WeakMap<object, ManagedStyleRecord>();

function buildThemeVariablesCSS(themeFn?: () => PluginTheme): string {
  if (!themeFn) return "";
  let current: PluginTheme;
  try {
    current = themeFn();
  } catch {
    return "";
  }
  const tokens = current?.tokens;
  if (!tokens) return "";
  const pairs: Array<[string, string | undefined]> = [
    ["--ekdp-bg", tokens["--color-bg"]],
    ["--ekdp-bg-secondary", tokens["--color-bg-secondary"]],
    ["--ekdp-surface", tokens["--color-surface"]],
    ["--ekdp-surface-elevated", tokens["--color-surface-elevated"]],
    ["--ekdp-text", tokens["--color-text"]],
    ["--ekdp-text-secondary", tokens["--color-text-secondary"]],
    ["--ekdp-text-muted", tokens["--color-text-muted"]],
    ["--ekdp-line", tokens["--color-line"]],
    ["--ekdp-border", tokens["--color-border"]],
    ["--ekdp-hover", tokens["--color-hover"]],
    ["--ekdp-active", tokens["--color-active"]],
    ["--ekdp-accent", tokens["--color-accent"]],
    ["--ekdp-success", tokens["--color-success"]],
    ["--ekdp-warning", tokens["--color-warning"]],
    ["--ekdp-danger", tokens["--color-danger"]],
    ["--ekdp-radius-sm", tokens["--radius-sm"]],
    ["--ekdp-radius-md", tokens["--radius-md"]],
    ["--ekdp-radius-lg", tokens["--radius-lg"]],
    ["--ekdp-shadow-sm", tokens["--shadow-sm"]],
    ["--ekdp-shadow-md", tokens["--shadow-md"]],
    ["--ekdp-font-ui", tokens["--font-ui"]],
    ["--ekdp-font-mono", tokens["--font-mono"]],
    ["--ekdp-text-xs", tokens["--text-xs"]],
    ["--ekdp-text-sm", tokens["--text-sm"]],
    ["--ekdp-text-md", tokens["--text-md"]],
    ["--ekdp-space-1", tokens["--space-1"]],
    ["--ekdp-space-2", tokens["--space-2"]],
    ["--ekdp-space-3", tokens["--space-3"]],
    ["--ekdp-space-4", tokens["--space-4"]],
    ["--ekdp-space-5", tokens["--space-5"]],
    ["--ekdp-space-6", tokens["--space-6"]],
  ];
  const declarations = pairs
    .filter(([, value]) => typeof value === "string" && value.trim().length > 0)
    .map(([name, value]) => `  ${name}: ${value};`)
    .join("\n");
  if (!declarations) return "";
  return `:root, :host, [data-ekdp-scheme="${current.scheme}"] {\n${declarations}\n}\n`;
}

export function ensureUIKitStyles(
  target?: Document | ShadowRoot | null,
  options: UIKitStylesOptions = {},
): UIKitStylesHandle {
  const resolvedTarget = target ?? (typeof document !== "undefined" ? document : null);
  if (!resolvedTarget) {
    return { syncTheme() {}, dispose() {} };
  }
  const isDoc = typeof (resolvedTarget as Document).createElement === "function";
  const ownerDoc = isDoc
    ? (resolvedTarget as Document)
    : ((resolvedTarget as ShadowRoot).ownerDocument ?? (typeof document !== "undefined" ? document : null));
  const styleHost = isDoc
    ? ((resolvedTarget as Document).head ?? (resolvedTarget as Document).documentElement ?? (resolvedTarget as Document).body)
    : resolvedTarget;
  if (!ownerDoc || !styleHost || typeof (styleHost as { append?: unknown }).append !== "function") {
    return { syncTheme() {}, dispose() {} };
  }

  let record = managedStyles.get(resolvedTarget);
  const incomingCss = typeof options.cssText === "string" && options.cssText.trim()
    ? options.cssText
    : DEFAULT_KIT_STYLES;

  if (record && (record.styleEl as { isConnected?: boolean }).isConnected !== false) {
    record.refs += 1;
    if (options.cssText && options.cssText.trim() && options.cssText.length > record.baseCss.length) {
      record.baseCss = options.cssText;
    }
    if (options.theme && !record.theme) {
      record.theme = options.theme;
    }
    record.syncTheme();
  } else {
    const existing = (styleHost as ParentNode).querySelector?.(`style[${KIT_STYLE_ATTRIBUTE}]`) as HTMLStyleElement | null;
    const styleEl = existing ?? (ownerDoc.createElement("style") as HTMLStyleElement);
    styleEl.setAttribute(KIT_STYLE_ATTRIBUTE, "true");
    if (!existing) {
      (styleHost as { append: (node: Node) => void }).append(styleEl);
    }
    const created: ManagedStyleRecord = {
      styleEl,
      refs: 1,
      baseCss: incomingCss,
      theme: options.theme,
      syncTheme() {
        const themeBlock = buildThemeVariablesCSS(created.theme);
        created.styleEl.textContent = themeBlock ? `${created.baseCss}\n${themeBlock}` : created.baseCss;
      },
      stopWatch: () => {},
    };

    const watchers: Array<() => void> = [];
    const docEl = ownerDoc.documentElement;
    if (docEl && typeof MutationObserver === "function") {
      try {
        const observer = new MutationObserver(() => created.syncTheme());
        observer.observe(docEl, { attributes: true, attributeFilter: ["data-color-scheme", "data-theme"] });
        watchers.push(() => observer.disconnect());
      } catch {
        // ignore synthetic documentElement instances that cannot be observed
      }
    }
    const view = ownerDoc.defaultView ?? (typeof window !== "undefined" ? window : null);
    if (view && typeof view.matchMedia === "function") {
      try {
        const query = view.matchMedia("(prefers-color-scheme: dark)");
        const onSchemeChange = () => created.syncTheme();
        if (typeof query.addEventListener === "function") {
          query.addEventListener("change", onSchemeChange);
          watchers.push(() => query.removeEventListener("change", onSchemeChange));
        } else if (typeof query.addListener === "function") {
          query.addListener(onSchemeChange);
          watchers.push(() => query.removeListener?.(onSchemeChange));
        }
      } catch {
        // ignore environments without functional matchMedia
      }
    }
    created.stopWatch = () => {
      for (const stop of watchers.splice(0, watchers.length)) {
        try {
          stop();
        } catch {
          // ignore
        }
      }
    };
    created.syncTheme();
    managedStyles.set(resolvedTarget, created);
    record = created;
  }

  let disposed = false;
  return {
    syncTheme() {
      if (!disposed) record?.syncTheme();
    },
    dispose() {
      if (disposed || !record) return;
      disposed = true;
      record.refs -= 1;
      if (record.refs <= 0) {
        record.stopWatch();
        record.styleEl.remove?.();
        if (managedStyles.get(resolvedTarget) === record) {
          managedStyles.delete(resolvedTarget);
        }
      }
    },
  };
}

export interface UIKitOverlayMountResult {
  container?: HTMLElement | null;
  dispose(): void;
}

export type UIKitOverlayHost = (
  overlay: HTMLElement,
  meta: { kind: "drawer" | "modal"; title: string; target?: HTMLElement | null },
) => UIKitOverlayMountResult | (() => void) | void;

export interface UIKitCallbackErrorInfo {
  component: string;
  callback: string;
}

export interface UIKitFactoryOptions {
  document?: Document;
  theme?: () => PluginTheme;
  onDispose?: (cleanup: () => void) => void;
  mountOverlay?: UIKitOverlayHost;
  overlayContainer?: HTMLElement | (() => HTMLElement | null);
  onCallbackError?: (error: unknown, info: UIKitCallbackErrorInfo) => void;
}

type ListenerRecord = {
  target: EventTarget;
  type: string;
  listener: EventListenerOrEventListenerObject;
  options?: boolean | AddEventListenerOptions;
};

function attachDispose<T extends HTMLElement>(element: T, teardown: () => void): KitElement<T> {
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    try {
      teardown();
    } finally {
      element.remove?.();
    }
  };
  return Object.assign(element, { dispose });
}

function disposeIfPresent(node: unknown): void {
  if (node && typeof node === "object" && "dispose" in node && typeof (node as { dispose?: unknown }).dispose === "function") {
    try {
      (node as { dispose: () => void }).dispose();
    } catch {
      // ignore nested teardown failures
    }
  }
}

function bindListener(
  list: ListenerRecord[],
  target: EventTarget | null | undefined,
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions,
): void {
  if (!target || typeof target.addEventListener !== "function") return;
  target.addEventListener(type, listener, options);
  list.push({ target, type, listener, options });
}

function releaseListeners(list: ListenerRecord[]): void {
  for (const item of list.splice(0, list.length)) {
    item.target.removeEventListener?.(item.type, item.listener, item.options);
  }
}

function appendContent(doc: Document, container: HTMLElement, content: HTMLElement | string): HTMLElement | null {
  if (typeof content === "string") {
    const p = doc.createElement("p");
    p.className = "ekdp-kit-text";
    p.textContent = content;
    container.append(p);
    return null;
  }
  container.append(content);
  return content;
}

function applySchemeDataset(element: HTMLElement, theme?: () => PluginTheme): void {
  if (!theme) return;
  try {
    const scheme = theme().scheme;
    if (scheme === "light" || scheme === "dark") {
      element.setAttribute("data-ekdp-scheme", scheme);
    }
  } catch {
    // ignore theme query errors in minimal test stubs
  }
}

export function createUIKit(factoryOptions: UIKitFactoryOptions = {}): PluginUIKit {
  function resolveDoc(): Document {
    const doc = factoryOptions.document ?? (typeof document !== "undefined" ? document : null);
    if (!doc) {
      throw new Error("当前环境缺少 document，无法创建插件 UI 组件");
    }
    return doc;
  }

  function track(cleanup: () => void): void {
    factoryOptions.onDispose?.(cleanup);
  }

  function reportCallbackError(error: unknown, component: string, callback: string): void {
    if (typeof factoryOptions.onCallbackError === "function") {
      factoryOptions.onCallbackError(error, { component, callback });
      return;
    }
    if (typeof console !== "undefined") {
      console.warn(`[ekdp-kit:${component}.${callback}]`, error);
    }
  }

  function invokeCallback<T>(component: string, callback: string, fn: () => T): T | undefined {
    try {
      const result = fn();
      if (
        result
        && (typeof result === "object" || typeof result === "function")
        && typeof (result as unknown as PromiseLike<unknown>).then === "function"
      ) {
        Promise.resolve(result as unknown as PromiseLike<unknown>).catch(error => {
          reportCallbackError(error, component, callback);
        });
      }
      return result;
    } catch (error) {
      reportCallbackError(error, component, callback);
      return undefined;
    }
  }

  function createButton(options: KitButtonOptions): KitElement<HTMLButtonElement> {
    const doc = resolveDoc();
    const button = doc.createElement("button") as HTMLButtonElement;
    const variant = options.variant ?? "secondary";
    const size = options.size ?? "md";
    const loading = Boolean(options.loading);
    const disabled = Boolean(options.disabled || loading);

    button.type = options.type ?? "button";
    button.setAttribute("type", button.type);
    button.className = `ekdp-kit-btn ekdp-kit-btn--${variant} ekdp-kit-btn--${size}${loading ? " is-loading" : ""}`;
    applySchemeDataset(button, factoryOptions.theme);
    button.disabled = disabled;
    if (disabled) button.setAttribute("disabled", "");
    if (loading) button.setAttribute("aria-busy", "true");
    if (options.ariaLabel) button.setAttribute("aria-label", options.ariaLabel);

    if (loading) {
      const spinner = doc.createElement("span");
      spinner.className = "ekdp-kit-spinner ekdp-kit-spinner--sm";
      spinner.setAttribute("aria-hidden", "true");
      button.append(spinner);
    }
    const labelSpan = doc.createElement("span");
    labelSpan.className = "ekdp-kit-btn-label";
    labelSpan.textContent = options.label;
    button.append(labelSpan);

    const listeners: ListenerRecord[] = [];
    if (typeof options.onClick === "function") {
      bindListener(listeners, button, "click", event => {
        if (button.disabled || button.hasAttribute("disabled")) return;
        invokeCallback("button", "onClick", () => options.onClick?.(event as MouseEvent));
      });
    }

    return attachDispose(button, () => releaseListeners(listeners));
  }

  function createInput(options: KitInputOptions = {}): KitElement<HTMLInputElement> {
    const doc = resolveDoc();
    const input = doc.createElement("input") as HTMLInputElement;
    const type = options.type ?? "text";
    input.type = type;
    input.setAttribute("type", type);
    input.className = "ekdp-kit-input";
    applySchemeDataset(input, factoryOptions.theme);
    input.value = options.value ?? "";
    input.setAttribute("value", input.value);
    if (options.placeholder !== undefined) {
      input.placeholder = options.placeholder;
      input.setAttribute("placeholder", options.placeholder);
    }
    if (options.name !== undefined) {
      input.name = options.name;
      input.setAttribute("name", options.name);
    }
    if (options.min !== undefined) input.setAttribute("min", String(options.min));
    if (options.max !== undefined) input.setAttribute("max", String(options.max));
    if (options.step !== undefined) input.setAttribute("step", String(options.step));
    if (options.pattern !== undefined) input.setAttribute("pattern", options.pattern);
    if (options.autocomplete !== undefined) input.setAttribute("autocomplete", options.autocomplete);
    if (options.required) {
      input.required = true;
      input.setAttribute("required", "");
      input.setAttribute("aria-required", "true");
    }
    if (options.ariaLabel) input.setAttribute("aria-label", options.ariaLabel);
    input.disabled = Boolean(options.disabled);
    if (options.disabled) input.setAttribute("disabled", "");

    const listeners: ListenerRecord[] = [];
    if (typeof options.onInput === "function") {
      bindListener(listeners, input, "input", event => {
        invokeCallback("input", "onInput", () => options.onInput?.(String(input.value ?? ""), event));
      });
    }
    if (typeof options.onChange === "function") {
      bindListener(listeners, input, "change", event => {
        invokeCallback("input", "onChange", () => options.onChange?.(String(input.value ?? ""), event));
      });
    }

    return attachDispose(input, () => releaseListeners(listeners));
  }

  function createSelect(options: KitSelectOptions): KitElement<HTMLSelectElement> {
    const doc = resolveDoc();
    const select = doc.createElement("select") as HTMLSelectElement;
    select.className = "ekdp-kit-select";
    applySchemeDataset(select, factoryOptions.theme);
    if (options.ariaLabel) select.setAttribute("aria-label", options.ariaLabel);
    if (options.required) {
      select.required = true;
      select.setAttribute("required", "");
      select.setAttribute("aria-required", "true");
    }
    select.disabled = Boolean(options.disabled);
    if (options.disabled) select.setAttribute("disabled", "");

    const initialValue = options.value ?? options.options[0]?.value ?? "";
    for (const item of options.options) {
      const opt = doc.createElement("option") as HTMLOptionElement;
      opt.value = item.value;
      opt.setAttribute("value", item.value);
      opt.textContent = item.label;
      if (item.disabled) {
        opt.disabled = true;
        opt.setAttribute("disabled", "");
      }
      if (item.value === initialValue) {
        opt.selected = true;
        opt.setAttribute("selected", "");
      }
      select.append(opt);
    }
    select.value = initialValue;

    const listeners: ListenerRecord[] = [];
    if (typeof options.onChange === "function") {
      bindListener(listeners, select, "change", event => {
        invokeCallback("select", "onChange", () => options.onChange?.(String(select.value ?? ""), event));
      });
    }

    return attachDispose(select, () => releaseListeners(listeners));
  }

  function createSwitch(options: KitSwitchOptions = {}): KitSwitchElement {
    const doc = resolveDoc();
    const row = doc.createElement("div") as HTMLDivElement;
    row.className = "ekdp-kit-switch-row";
    applySchemeDataset(row, factoryOptions.theme);

    let state = Boolean(options.checked);
    const disabled = Boolean(options.disabled);

    const button = doc.createElement("button") as HTMLButtonElement;
    button.type = "button";
    button.setAttribute("type", "button");
    button.setAttribute("role", "switch");
    button.className = `ekdp-kit-switch${state ? " is-checked" : ""}`;
    button.setAttribute("aria-checked", String(state));
    button.setAttribute("data-checked", String(state));
    if (options.ariaLabel || options.label) {
      button.setAttribute("aria-label", options.ariaLabel ?? options.label ?? "");
    }
    button.disabled = disabled;
    if (disabled) button.setAttribute("disabled", "");

    const thumb = doc.createElement("span");
    thumb.className = "ekdp-kit-switch-thumb";
    thumb.setAttribute("aria-hidden", "true");
    button.append(thumb);

    const setChecked = (next: boolean) => {
      state = Boolean(next);
      button.setAttribute("aria-checked", String(state));
      button.setAttribute("data-checked", String(state));
      button.classList.toggle("is-checked", state);
    };

    const toggle = (event: Event) => {
      if (button.disabled || button.hasAttribute("disabled")) return;
      setChecked(!state);
      if (typeof options.onChange === "function") {
        invokeCallback("switch", "onChange", () => options.onChange?.(state, event));
      }
    };

    const listeners: ListenerRecord[] = [];
    bindListener(listeners, button, "click", toggle);

    if (options.label || options.description) {
      const copy = doc.createElement("div");
      copy.className = "ekdp-kit-switch-copy";
      if (options.label) {
        const labelEl = doc.createElement("span");
        labelEl.className = "ekdp-kit-switch-label";
        labelEl.textContent = options.label;
        copy.append(labelEl);
      }
      if (options.description) {
        const descEl = doc.createElement("span");
        descEl.className = "ekdp-kit-switch-desc";
        descEl.textContent = options.description;
        copy.append(descEl);
      }
      row.append(copy, button);
    } else {
      row.append(button);
    }

    const wrapped = attachDispose(row, () => releaseListeners(listeners));
    Object.defineProperty(wrapped, "checked", {
      enumerable: true,
      get: () => state,
    });
    Object.defineProperty(wrapped, "button", {
      enumerable: true,
      get: () => button,
    });
    return Object.assign(wrapped, { setChecked }) as KitSwitchElement;
  }

  function createList<T>(options: KitListOptions<T>): KitListElement<T> {
    const doc = resolveDoc();
    const wrap = doc.createElement("div") as HTMLDivElement;
    wrap.className = "ekdp-kit-list-wrap";
    applySchemeDataset(wrap, factoryOptions.theme);

    let itemDisposers: Array<() => void> = [];

    const clearItems = () => {
      for (const cleanup of itemDisposers.splice(0, itemDisposers.length)) {
        try {
          cleanup();
        } catch {
          // ignore
        }
      }
      wrap.replaceChildren();
    };

    const render = (items: readonly T[]) => {
      clearItems();
      if (!items.length) {
        const empty = doc.createElement("div");
        empty.className = "ekdp-kit-list-empty";
        empty.textContent = options.emptyText ?? "暂无数据";
        wrap.append(empty);
        return;
      }
      const list = doc.createElement("ul");
      list.className = "ekdp-kit-list";
      items.forEach((item, index) => {
        let rendered: HTMLElement | string | undefined;
        try {
          rendered = options.renderItem(item, index);
          if (
            rendered
            && (typeof rendered === "object" || typeof rendered === "function")
            && typeof (rendered as unknown as PromiseLike<unknown>).then === "function"
          ) {
            Promise.resolve(rendered as unknown as PromiseLike<unknown>).catch(error => {
              reportCallbackError(error, "list", "renderItem");
            });
            return;
          }
        } catch (error) {
          if (typeof factoryOptions.onCallbackError === "function") {
            reportCallbackError(error, "list", "renderItem");
            return;
          }
          throw error;
        }
        const li = doc.createElement("li");
        li.className = "ekdp-kit-list-item";
        if (typeof rendered === "string") {
          li.textContent = rendered;
        } else if (rendered) {
          li.append(rendered);
          itemDisposers.push(() => disposeIfPresent(rendered));
        }
        list.append(li);
      });
      wrap.append(list);
    };

    render(options.items);

    const wrapped = attachDispose(wrap, clearItems);
    return Object.assign(wrapped, { update: render }) as KitListElement<T>;
  }

  function createOverlayBase(
    kind: "drawer" | "modal",
    title: string,
    content: HTMLElement | string,
    extra: {
      width?: number | string;
      actions?: readonly KitModalAction[];
      container?: HTMLElement;
      onClose?: () => void;
    },
  ): KitOverlayElement {
    const doc = resolveDoc();
    const backdrop = doc.createElement("div") as HTMLDivElement;
    backdrop.className = `ekdp-kit-overlay ekdp-kit-${kind}-backdrop`;
    backdrop.setAttribute("role", "presentation");
    applySchemeDataset(backdrop, factoryOptions.theme);

    const panel = doc.createElement(kind === "drawer" ? "aside" : "div");
    panel.className = `ekdp-kit-${kind}`;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", title);
    if (kind === "drawer" && extra.width !== undefined) {
      panel.style.width = typeof extra.width === "number" ? `${extra.width}px` : extra.width;
    }

    const head = doc.createElement("div");
    head.className = `ekdp-kit-${kind}-head`;
    const titleEl = doc.createElement("h3");
    titleEl.className = `ekdp-kit-${kind}-title`;
    titleEl.textContent = title;
    const closeBtn = doc.createElement("button") as HTMLButtonElement;
    closeBtn.type = "button";
    closeBtn.setAttribute("type", "button");
    closeBtn.className = "ekdp-kit-icon-btn";
    closeBtn.setAttribute("aria-label", "关闭");
    closeBtn.textContent = "×";
    head.append(titleEl, closeBtn);

    const body = doc.createElement("div");
    body.className = `ekdp-kit-${kind}-body`;
    const contentNode = appendContent(doc, body, content);

    panel.append(head, body);

    const actionButtons: Array<KitElement<HTMLButtonElement>> = [];
    if (kind === "modal" && extra.actions && extra.actions.length > 0) {
      const foot = doc.createElement("div");
      foot.className = "ekdp-kit-modal-foot";
      for (const action of extra.actions) {
        const btn = createButton({
          label: action.label,
          variant: action.variant,
          size: action.size ?? "sm",
          disabled: action.disabled,
          loading: action.loading,
          onClick: async event => {
            if (typeof action.onClick === "function") {
              try {
                await action.onClick(event);
              } catch (error) {
                reportCallbackError(error, "modal", "action.onClick");
                return;
              }
            }
            if (action.closeOnClick !== false) close();
          },
        });
        actionButtons.push(btn);
        foot.append(btn);
      }
      panel.append(foot);
    }

    backdrop.append(panel);

    const listeners: ListenerRecord[] = [];
    let openState = false;
    let disposed = false;
    let mountHandle: UIKitOverlayMountResult | null = null;

    const detachOverlayListeners = () => releaseListeners(listeners);

    const releaseMount = () => {
      const current = mountHandle;
      mountHandle = null;
      if (current) {
        try {
          current.dispose();
        } catch {
          // ignore host overlay teardown failure
        }
      }
      backdrop.remove?.();
    };

    const onKeyDown = (event: Event) => {
      const key = (event as KeyboardEvent).key;
      if (key === "Escape" || key === "Esc") {
        event.preventDefault?.();
        close();
      }
    };

    const close = () => {
      if (!openState) return;
      openState = false;
      detachOverlayListeners();
      releaseMount();
      if (typeof extra.onClose === "function") {
        invokeCallback(kind, "onClose", () => extra.onClose!());
      }
    };

    const open = () => {
      if (disposed || openState) return;
      let handle: UIKitOverlayMountResult;
      if (typeof factoryOptions.mountOverlay === "function") {
        const result = factoryOptions.mountOverlay(backdrop, {
          kind,
          title,
          target: extra.container ?? null,
        });
        if (typeof result === "function") {
          handle = { dispose: result };
        } else if (result && typeof result.dispose === "function") {
          handle = result;
        } else {
          handle = { dispose: () => { backdrop.remove?.(); } };
        }
        const hostContainer = handle.container ?? backdrop.parentElement;
        if (
          hostContainer
          && !hostContainer.classList?.contains("ekdp-kit-overlay-host")
          && hostContainer.id !== "ekdp-floating-layer"
        ) {
          backdrop.classList?.add("is-contained");
        } else {
          backdrop.classList?.remove("is-contained");
        }
      } else {
        const explicitTarget = extra.container
          ?? (typeof factoryOptions.overlayContainer === "function"
            ? factoryOptions.overlayContainer()
            : factoryOptions.overlayContainer)
          ?? null;
        if (!explicitTarget || explicitTarget === doc.body || explicitTarget === doc.documentElement) {
          throw new PluginError(
            403,
            "PLUGIN_OVERLAY_HOST_REQUIRED",
            "创建弹窗或抽屉需要宿主受控覆盖层回调或受管容器，禁止直接挂载到 document.body",
          );
        }
        backdrop.classList?.add("is-contained");
        explicitTarget.append(backdrop);
        handle = {
          container: explicitTarget,
          dispose: () => {
            backdrop.remove?.();
          },
        };
      }
      mountHandle = handle;
      openState = true;
      bindListener(listeners, closeBtn, "click", () => close());
      bindListener(listeners, backdrop, "click", event => {
        if (event.target === backdrop) close();
      });
      bindListener(listeners, doc, "keydown", onKeyDown);
    };

    const dispose = () => {
      if (disposed) return;
      disposed = true;
      openState = false;
      detachOverlayListeners();
      for (const btn of actionButtons.splice(0, actionButtons.length)) btn.dispose();
      disposeIfPresent(contentNode);
      releaseMount();
    };

    try {
      open();
    } catch (error) {
      dispose();
      throw error;
    }
    track(dispose);

    Object.defineProperty(backdrop, "isOpen", {
      enumerable: true,
      get: () => openState,
    });
    return Object.assign(backdrop, { open, close, dispose }) as KitOverlayElement;
  }

  function createDrawer(options: KitDrawerOptions): KitOverlayElement {
    return createOverlayBase("drawer", options.title, options.content, {
      width: options.width,
      container: options.container,
      onClose: options.onClose,
    });
  }

  function createModal(options: KitModalOptions): KitOverlayElement {
    return createOverlayBase("modal", options.title, options.content, {
      actions: options.actions ? [...options.actions] : undefined,
      container: options.container,
      onClose: options.onClose,
    });
  }

  function createEmptyState(options: KitEmptyStateOptions): KitElement<HTMLDivElement> {
    const doc = resolveDoc();
    const box = doc.createElement("div") as HTMLDivElement;
    box.className = "ekdp-kit-empty";
    applySchemeDataset(box, factoryOptions.theme);

    const titleEl = doc.createElement("div");
    titleEl.className = "ekdp-kit-empty-title";
    titleEl.textContent = options.title;
    box.append(titleEl);

    if (options.description) {
      const desc = doc.createElement("p");
      desc.className = "ekdp-kit-empty-desc";
      desc.textContent = options.description;
      box.append(desc);
    }

    let actionNode: HTMLElement | null = null;
    if (options.action) {
      const actionWrap = doc.createElement("div");
      actionWrap.className = "ekdp-kit-empty-action";
      if (typeof (options.action as HTMLElement).tagName === "string") {
        actionNode = options.action as HTMLElement;
      } else {
        actionNode = createButton(options.action as KitButtonOptions);
      }
      actionWrap.append(actionNode);
      box.append(actionWrap);
    }

    return attachDispose(box, () => disposeIfPresent(actionNode));
  }

  function createLoadingState(options: KitLoadingStateOptions = {}): KitElement<HTMLDivElement> {
    const doc = resolveDoc();
    const box = doc.createElement("div") as HTMLDivElement;
    box.className = "ekdp-kit-loading";
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    applySchemeDataset(box, factoryOptions.theme);

    const spinner = doc.createElement("span");
    spinner.className = "ekdp-kit-spinner";
    spinner.setAttribute("aria-hidden", "true");

    const label = doc.createElement("span");
    label.className = "ekdp-kit-loading-label";
    label.textContent = options.label ?? "加载中…";

    box.append(spinner, label);
    return attachDispose(box, () => {});
  }

  function createCard(options: KitCardOptions): KitElement<HTMLElement> {
    const doc = resolveDoc();
    const card = doc.createElement("section");
    card.className = "ekdp-kit-card";
    applySchemeDataset(card, factoryOptions.theme);

    if (options.title || options.description) {
      const head = doc.createElement("header");
      head.className = "ekdp-kit-card-head";
      if (options.title) {
        const titleEl = doc.createElement("h4");
        titleEl.className = "ekdp-kit-card-title";
        titleEl.textContent = options.title;
        head.append(titleEl);
      }
      if (options.description) {
        const descEl = doc.createElement("p");
        descEl.className = "ekdp-kit-card-desc";
        descEl.textContent = options.description;
        head.append(descEl);
      }
      card.append(head);
    }

    const body = doc.createElement("div");
    body.className = "ekdp-kit-card-body";
    const bodyNode = appendContent(doc, body, options.body);
    card.append(body);

    let footerNode: HTMLElement | null = null;
    if (options.footer !== undefined) {
      const foot = doc.createElement("footer");
      foot.className = "ekdp-kit-card-foot";
      footerNode = appendContent(doc, foot, options.footer);
      card.append(foot);
    }

    return attachDispose(card, () => {
      disposeIfPresent(bodyNode);
      disposeIfPresent(footerNode);
    });
  }

  function createBadge(options: KitBadgeOptions): KitElement<HTMLSpanElement> {
    const doc = resolveDoc();
    const badge = doc.createElement("span") as HTMLSpanElement;
    const tone = options.tone ?? "neutral";
    badge.className = `ekdp-kit-badge ekdp-kit-badge--${tone}`;
    applySchemeDataset(badge, factoryOptions.theme);
    badge.textContent = options.label;
    return attachDispose(badge, () => {});
  }

  return {
    createButton,
    createInput,
    createSelect,
    createSwitch,
    createList,
    createDrawer,
    createModal,
    createEmptyState,
    createLoadingState,
    createCard,
    createBadge,
  };
}

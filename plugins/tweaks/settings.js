const STYLE_ATTR = "data-ekdp-tweaks-settings";
const UPDATED_EVENT = "ekdp-tweaks:updated";
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const CONFIG_KEYS = Object.freeze([
  "widescreen",
  "chatMaxWidth",
  "sidebarTidy",
  "accentPreset",
  "customAccentHex",
  "compactDensity",
  "subtleCodeFontScale",
]);

const DEFAULT_CONFIG = Object.freeze({
  widescreen: false,
  chatMaxWidth: 1160,
  sidebarTidy: false,
  accentPreset: "default",
  customAccentHex: "",
  compactDensity: false,
  subtleCodeFontScale: 100,
});

const WIDTH_PRESETS = Object.freeze([960, 1160, 1400, 1600]);
const CODE_SCALE_PRESETS = Object.freeze([90, 100, 110]);

const ACCENT_OPTIONS = Object.freeze([
  { id: "default", label: "默认", hex: "", detail: "跟随官方主题" },
  { id: "glacier", label: "冰川蓝", hex: "#1783ff", detail: "#1783ff" },
  { id: "emerald", label: "翡翠绿", hex: "#0f9d76", detail: "#0f9d76" },
  { id: "amber", label: "琥珀橙", hex: "#d97706", detail: "#d97706" },
  { id: "coral", label: "珊瑚红", hex: "#e11d48", detail: "#e11d48" },
  { id: "teal", label: "石墨青", hex: "#0891b2", detail: "#0891b2" },
]);

const VALID_PRESETS = new Set(["default", "custom", ...ACCENT_OPTIONS.map((item) => item.id)]);

const STYLES = `
.ekdp-tw-root {
  --tw-bg: var(--ekdp-bg, var(--color-bg, #ffffff));
  --tw-surface: var(--ekdp-surface, var(--color-surface, #ffffff));
  --tw-sunken: var(--ekdp-bg-secondary, var(--color-bg-secondary, #f5f5f5));
  --tw-text: var(--ekdp-text, var(--color-text, rgba(0, 0, 0, 0.9)));
  --tw-muted: var(--ekdp-text-muted, var(--color-text-muted, var(--color-text-secondary, #626262)));
  --tw-line: var(--ekdp-line, var(--color-line, rgba(0, 0, 0, 0.12)));
  --tw-border: var(--ekdp-border, var(--color-border, rgba(0, 0, 0, 0.16)));
  --tw-hover: var(--ekdp-hover, var(--color-hover, rgba(0, 0, 0, 0.05)));
  --tw-accent: var(--ekdp-accent, var(--color-accent, var(--blue, #1783ff)));
  --tw-success: var(--ekdp-success, var(--color-success, #27865a));
  --tw-danger: var(--ekdp-danger, var(--color-danger, #c64b52));
  --tw-font-ui: var(--ekdp-font-ui, var(--font-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, "PingFang SC", sans-serif));
  --tw-font-mono: var(--ekdp-font-mono, var(--font-mono, ui-monospace, "SF Mono", Menlo, Consolas, monospace));

  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
  color: var(--tw-text);
  font-family: var(--tw-font-ui);
  font-size: 13px;
  line-height: 1.5;
  box-sizing: border-box;
}

html[data-color-scheme="dark"] .ekdp-tw-root,
.ekd-root[data-color-scheme="dark"] .ekdp-tw-root,
.ekdp-tw-root[data-ekdp-scheme="dark"] {
  --tw-bg: var(--ekdp-bg, var(--color-bg, #121212));
  --tw-surface: var(--ekdp-surface, var(--color-surface, #1b1b1b));
  --tw-sunken: var(--ekdp-bg-secondary, var(--color-bg-secondary, #1a1a1a));
  --tw-text: var(--ekdp-text, var(--color-text, rgba(255, 255, 255, 0.88)));
  --tw-muted: var(--ekdp-text-muted, var(--color-text-muted, var(--color-text-secondary, #a3a3a3)));
  --tw-line: var(--ekdp-line, var(--color-line, rgba(255, 255, 255, 0.12)));
  --tw-border: var(--ekdp-border, var(--color-border, rgba(255, 255, 255, 0.16)));
  --tw-hover: var(--ekdp-hover, var(--color-hover, rgba(255, 255, 255, 0.06)));
  --tw-accent: var(--ekdp-accent, var(--color-accent, var(--blue, #1a88ff)));
  --tw-success: var(--ekdp-success, var(--color-success, #67ca8c));
  --tw-danger: var(--ekdp-danger, var(--color-danger, #ff8a8c));
}

.ekdp-tw-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 14px;
  border: 1px solid var(--tw-line);
  border-radius: 10px;
  background: var(--tw-sunken);
}

.ekdp-tw-banner-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1 1 240px;
}

.ekdp-tw-banner-title {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: var(--tw-text);
}

.ekdp-tw-banner-desc {
  margin: 0;
  font-size: 12px;
  color: var(--tw-muted);
}

.ekdp-tw-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ekdp-tw-pill {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border: 1px solid var(--tw-line);
  border-radius: 999px;
  background: var(--tw-surface);
  color: var(--tw-muted);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.ekdp-tw-pill.is-active {
  border-color: color-mix(in srgb, var(--tw-accent) 42%, transparent);
  background: color-mix(in srgb, var(--tw-accent) 12%, transparent);
  color: var(--tw-accent);
}

.ekdp-tw-card {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--tw-line);
  border-radius: 10px;
  background: var(--tw-surface);
  overflow: hidden;
}

.ekdp-tw-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 14px;
  border-bottom: 1px solid var(--tw-line);
  background: var(--tw-sunken);
}

.ekdp-tw-card-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  letter-spacing: 0.01em;
  color: var(--tw-muted);
}

.ekdp-tw-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 12px 14px;
  border-top: 1px solid var(--tw-line);
}

.ekdp-tw-row:first-of-type {
  border-top: 0;
}

.ekdp-tw-row-stack {
  flex-direction: column;
  align-items: stretch;
  gap: 10px;
}

.ekdp-tw-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.ekdp-tw-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.ekdp-tw-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--tw-text);
}

.ekdp-tw-hint {
  font-size: 12px;
  line-height: 1.45;
  color: var(--tw-muted);
}

.ekdp-tw-switch {
  flex: none;
  width: 38px;
  height: 22px;
  padding: 0;
  border: 1px solid color-mix(in srgb, var(--tw-border) 90%, transparent);
  border-radius: 999px;
  background: color-mix(in srgb, var(--tw-muted) 24%, transparent);
  cursor: pointer;
  position: relative;
  transition: background 140ms ease, border-color 140ms ease;
}

.ekdp-tw-switch::after {
  content: "";
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.24);
  transition: transform 140ms ease;
}

.ekdp-tw-switch[aria-checked="true"] {
  border-color: transparent;
  background: var(--tw-accent);
}

.ekdp-tw-switch[aria-checked="true"]::after {
  transform: translateX(16px);
}

.ekdp-tw-slider-wrap {
  display: flex;
  align-items: center;
  gap: 12px;
}

.ekdp-tw-slider-wrap.is-muted {
  opacity: 0.65;
}

.ekdp-tw-range {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0;
  accent-color: var(--tw-accent);
  cursor: pointer;
}

.ekdp-tw-value-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 68px;
  height: 26px;
  padding: 0 8px;
  border: 1px solid var(--tw-line);
  border-radius: 6px;
  background: var(--tw-sunken);
  color: var(--tw-text);
  font-family: var(--tw-font-mono);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.ekdp-tw-chips {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.ekdp-tw-chip {
  height: 24px;
  padding: 0 8px;
  border: 1px solid var(--tw-line);
  border-radius: 6px;
  background: transparent;
  color: var(--tw-muted);
  font-family: var(--tw-font-mono);
  font-size: 11px;
  cursor: pointer;
  transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
}

.ekdp-tw-chip:hover {
  background: var(--tw-hover);
  color: var(--tw-text);
}

.ekdp-tw-chip[aria-pressed="true"] {
  border-color: color-mix(in srgb, var(--tw-accent) 52%, transparent);
  background: color-mix(in srgb, var(--tw-accent) 12%, transparent);
  color: var(--tw-accent);
  font-weight: 600;
}

.ekdp-tw-swatches {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
}

.ekdp-tw-swatch-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 7px 10px;
  border: 1px solid var(--tw-line);
  border-radius: 8px;
  background: var(--tw-bg);
  color: var(--tw-text);
  font-family: var(--tw-font-ui);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
  transition: border-color 120ms ease, background 120ms ease;
}

.ekdp-tw-swatch-btn:hover {
  background: var(--tw-hover);
}

.ekdp-tw-swatch-btn[aria-checked="true"] {
  border-color: var(--tw-accent);
  background: color-mix(in srgb, var(--tw-accent) 10%, transparent);
}

.ekdp-tw-dot {
  position: relative;
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  border: 1px solid rgba(128, 128, 128, 0.28);
  box-sizing: border-box;
}

.ekdp-tw-dot.is-default {
  background: linear-gradient(135deg, #1783ff 0%, #1783ff 50%, #e5e7eb 50%, #e5e7eb 100%);
}

.ekdp-tw-swatch-btn[aria-checked="true"] .ekdp-tw-dot::after {
  content: "";
  position: absolute;
  inset: 0;
  margin: auto;
  width: 6px;
  height: 10px;
  border: solid #ffffff;
  border-width: 0 2px 2px 0;
  transform: translateY(-1px) rotate(42deg);
  filter: drop-shadow(0 1px 1px rgba(0, 0, 0, 0.35));
}

.ekdp-tw-swatch-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.ekdp-tw-swatch-name {
  font-size: 12px;
  font-weight: 500;
  color: var(--tw-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ekdp-tw-swatch-hex {
  font-family: var(--tw-font-mono);
  font-size: 10.5px;
  color: var(--tw-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ekdp-tw-custom-hex {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.ekdp-tw-color-picker {
  flex: none;
  width: 32px;
  height: 32px;
  padding: 2px;
  border: 1px solid var(--tw-border);
  border-radius: 8px;
  background: var(--tw-bg);
  cursor: pointer;
  box-sizing: border-box;
}

.ekdp-tw-hex-input {
  width: 132px;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--tw-border);
  border-radius: 8px;
  background: var(--tw-bg);
  color: var(--tw-text);
  font-family: var(--tw-font-mono);
  font-size: 12.5px;
  box-sizing: border-box;
}

.ekdp-tw-hex-input[aria-invalid="true"] {
  border-color: var(--tw-danger);
}

.ekdp-tw-error {
  margin: 0;
  font-size: 11.5px;
  color: var(--tw-danger);
}

.ekdp-tw-code-preview {
  padding: 8px 10px;
  border: 1px solid var(--tw-line);
  border-radius: 8px;
  background: var(--tw-sunken);
  color: var(--tw-text);
  font-family: var(--tw-font-mono);
  line-height: 1.45;
  overflow-x: auto;
  white-space: nowrap;
}

.ekdp-tw-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding: 2px 2px 0;
}

.ekdp-tw-status {
  margin: 0;
  font-size: 12px;
  color: var(--tw-muted);
}

.ekdp-tw-status[data-tone="ok"] {
  color: var(--tw-success);
}

.ekdp-tw-status[data-tone="error"] {
  color: var(--tw-danger);
}

.ekdp-tw-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--tw-border);
  border-radius: 6px;
  background: var(--tw-surface);
  color: var(--tw-text);
  font-family: var(--tw-font-ui);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: background 120ms ease, opacity 120ms ease;
}

.ekdp-tw-btn:hover:not(:disabled) {
  background: var(--tw-hover);
}

.ekdp-tw-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.ekdp-tw-switch:focus-visible,
.ekdp-tw-range:focus-visible,
.ekdp-tw-chip:focus-visible,
.ekdp-tw-swatch-btn:focus-visible,
.ekdp-tw-color-picker:focus-visible,
.ekdp-tw-hex-input:focus-visible,
.ekdp-tw-btn:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--tw-accent) 60%, transparent);
}

@media (prefers-reduced-motion: reduce) {
  .ekdp-tw-switch,
  .ekdp-tw-switch::after,
  .ekdp-tw-chip,
  .ekdp-tw-swatch-btn,
  .ekdp-tw-btn {
    transition: none;
  }
}
`;

function clampInt(value, min, max, fallback) {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Math.round(num)));
}

function sanitizeHex(raw) {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : "";
}

function normalizeConfig(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const presetRaw = typeof source.accentPreset === "string" ? source.accentPreset.trim() : "";
  const accentPreset = VALID_PRESETS.has(presetRaw) ? presetRaw : DEFAULT_CONFIG.accentPreset;
  return {
    widescreen: source.widescreen === true,
    chatMaxWidth: clampInt(source.chatMaxWidth, 840, 1800, DEFAULT_CONFIG.chatMaxWidth),
    sidebarTidy: source.sidebarTidy === true,
    accentPreset,
    customAccentHex: sanitizeHex(source.customAccentHex),
    compactDensity: source.compactDensity === true,
    subtleCodeFontScale: clampInt(source.subtleCodeFontScale, 85, 120, DEFAULT_CONFIG.subtleCodeFontScale),
  };
}

function countActiveTweaks(config) {
  let count = 0;
  if (config.widescreen) count += 1;
  if (config.sidebarTidy) count += 1;
  if (config.accentPreset !== "default" && (config.accentPreset !== "custom" || Boolean(config.customAccentHex))) {
    count += 1;
  }
  if (config.compactDensity) count += 1;
  if (config.subtleCodeFontScale !== 100) count += 1;
  return count;
}

function isAtDefaults(config) {
  return (
    config.widescreen === DEFAULT_CONFIG.widescreen &&
    config.chatMaxWidth === DEFAULT_CONFIG.chatMaxWidth &&
    config.sidebarTidy === DEFAULT_CONFIG.sidebarTidy &&
    config.accentPreset === DEFAULT_CONFIG.accentPreset &&
    config.customAccentHex === DEFAULT_CONFIG.customAccentHex &&
    config.compactDensity === DEFAULT_CONFIG.compactDensity &&
    config.subtleCodeFontScale === DEFAULT_CONFIG.subtleCodeFontScale
  );
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function createSwitch(label, checked, onToggle) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "ekdp-tw-switch";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-label", label);
  button.setAttribute("aria-checked", String(Boolean(checked)));
  button.addEventListener("click", () => {
    if (button.disabled) return;
    const next = button.getAttribute("aria-checked") !== "true";
    button.setAttribute("aria-checked", String(next));
    onToggle(next);
  });
  return button;
}

async function readConfig(ctx) {
  if (!ctx?.storage?.get) return { ...DEFAULT_CONFIG };
  const raw = {};
  await Promise.all(
    CONFIG_KEYS.map(async (key) => {
      try {
        const value = await ctx.storage.get(key);
        if (value !== undefined) raw[key] = value;
      } catch {
        // use default value on storage error
      }
    }),
  );
  return normalizeConfig(raw);
}

const storagePersistStates = new WeakMap();
const fallbackPersistState = { chain: Promise.resolve(), committed: null, inFlightCount: 0 };

function getStoragePersistState(ctx) {
  const storage = ctx?.storage;
  if (!storage || (typeof storage !== "object" && typeof storage !== "function")) {
    return fallbackPersistState;
  }
  let state = storagePersistStates.get(storage);
  if (!state) {
    state = { chain: Promise.resolve(), committed: null, inFlightCount: 0 };
    storagePersistStates.set(storage, state);
  }
  return state;
}

async function writeConfigSnapshot(ctx, snapshot, getCommitted, onCommitted, dirtyKeys = null) {
  if (!ctx?.storage?.set) return { committed: snapshot, written: [] };
  const persistState = getStoragePersistState(ctx);
  persistState.inFlightCount += 1;
  const run = persistState.chain.then(async () => {
    const localCommitted = typeof getCommitted === "function" ? getCommitted() : getCommitted;
    const baseCommitted = persistState.committed
      ? { ...DEFAULT_CONFIG, ...persistState.committed }
      : { ...DEFAULT_CONFIG, ...(localCommitted || {}) };
    const effectiveSnapshot = { ...baseCommitted };
    const dirtySet = dirtyKeys instanceof Set ? dirtyKeys : null;
    for (const key of CONFIG_KEYS) {
      if (!dirtySet || dirtySet.has(key)) {
        if (snapshot[key] !== undefined) {
          effectiveSnapshot[key] = snapshot[key];
        }
      }
    }
    const entries = CONFIG_KEYS.map((key) => [key, effectiveSnapshot[key]]);
    const written = [];
    try {
      for (const [key, value] of entries) {
        await ctx.storage.set(key, value);
        written.push([key, baseCommitted[key] !== undefined ? baseCommitted[key] : value]);
      }
      persistState.committed = { ...effectiveSnapshot };
      if (typeof onCommitted === "function" && written.length > 0) {
        onCommitted(effectiveSnapshot, written);
      }
      return { committed: effectiveSnapshot, written };
    } catch (error) {
      for (const [key, oldValue] of written) {
        try {
          await ctx.storage.set(key, oldValue);
        } catch {
          error.rollbackFailed = true;
        }
      }
      error.committedSnapshot = { ...baseCommitted };
      throw error;
    } finally {
      persistState.inFlightCount = Math.max(0, persistState.inFlightCount - 1);
    }
  });
  persistState.chain = run.then(() => undefined, () => undefined);
  return run;
}

function dispatchTweaksUpdated(config, preview = false) {
  if (typeof globalThis.dispatchEvent !== "function") return;
  try {
    globalThis.dispatchEvent(
      new CustomEvent(UPDATED_EVENT, {
        detail: { config: { ...config }, preview: Boolean(preview), source: "settings" },
      }),
    );
  } catch {
    // ignore dispatch failure in non-DOM test environments
  }
}

export async function renderSettings(ctx, element) {
  let disposed = false;
  let styleEl = null;
  let root = null;
  let persistTimer = null;
  let schemaObserver = null;
  let writeSeq = 0;

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (schemaObserver) {
      schemaObserver.disconnect();
      schemaObserver = null;
    }
    globalThis.removeEventListener?.(UPDATED_EVENT, onExternalUpdate);
    root?.remove();
    styleEl?.remove();
  };

  ctx?.onDispose?.(cleanup);
  if (disposed) return cleanup;

  const persistState = getStoragePersistState(ctx);
  let config = await readConfig(ctx);
  if (disposed) return cleanup;
  if (persistState.inFlightCount === 0) {
    persistState.committed = { ...config };
  }
  let persistedConfig = { ...(persistState.committed || config) };
  const dirtySeq = new Map();

  styleEl = document.createElement("style");
  styleEl.setAttribute(STYLE_ATTR, "1");
  styleEl.textContent = STYLES;
  element.append(styleEl);

  root = el("section", "ekdp-tw-root");
  const scheme = ctx?.ui?.theme?.()?.scheme;
  if (scheme === "light" || scheme === "dark") {
    root.setAttribute("data-ekdp-scheme", scheme);
  }

  const banner = el("div", "ekdp-tw-banner");
  const bannerCopy = el("div", "ekdp-tw-banner-copy");
  bannerCopy.append(
    el("h3", "ekdp-tw-banner-title", "外观微调（实时预览）"),
    el("p", "ekdp-tw-banner-desc", "零数据权限，仅注入受控样式并在停用后完整还原官方界面。修改后立即无刷新生效。"),
  );
  const badges = el("div", "ekdp-tw-badges");
  const zeroPermPill = el("span", "ekdp-tw-pill", "零高权限");
  const activeCountPill = el("span", "ekdp-tw-pill");
  badges.append(zeroPermPill, activeCountPill);
  banner.append(bannerCopy, badges);

  const layoutCard = el("div", "ekdp-tw-card");
  const layoutHead = el("div", "ekdp-tw-card-head");
  layoutHead.append(el("h4", "ekdp-tw-card-title", "布局与侧栏"));
  layoutCard.append(layoutHead);

  const widescreenSwitch = createSwitch("对话区宽屏模式", config.widescreen, (next) => {
    void commitPatch({ widescreen: next }, next ? "已开启对话区宽屏模式。" : "已关闭对话区宽屏模式。");
  });
  const widescreenRow = el("div", "ekdp-tw-row");
  const widescreenCopy = el("div", "ekdp-tw-copy");
  widescreenCopy.append(
    el("span", "ekdp-tw-label", "对话区宽屏模式"),
    el("span", "ekdp-tw-hint", "放宽主对话消息流与输入框最大宽度，窄屏与分栏自动限制在 100% 内。"),
  );
  widescreenRow.append(widescreenCopy, widescreenSwitch);

  const widthRow = el("div", "ekdp-tw-row ekdp-tw-row-stack");
  const widthHead = el("div", "ekdp-tw-row-head");
  const widthCopy = el("div", "ekdp-tw-copy");
  const widthHint = el("span", "ekdp-tw-hint");
  widthCopy.append(el("span", "ekdp-tw-label", "对话区最大宽度"), widthHint);
  const widthValueTag = el("span", "ekdp-tw-value-tag");
  widthHead.append(widthCopy, widthValueTag);

  const widthSliderWrap = el("div", "ekdp-tw-slider-wrap");
  const widthSlider = document.createElement("input");
  widthSlider.type = "range";
  widthSlider.className = "ekdp-tw-range";
  widthSlider.min = "840";
  widthSlider.max = "1800";
  widthSlider.step = "10";
  widthSlider.setAttribute("aria-label", "对话区最大宽度（像素）");
  widthSliderWrap.append(widthSlider);

  const widthChips = el("div", "ekdp-tw-chips");
  const widthChipButtons = new Map();
  for (const preset of WIDTH_PRESETS) {
    const chip = el("button", "ekdp-tw-chip", `${preset} px`);
    chip.type = "button";
    chip.addEventListener("click", () => {
      void commitPatch(
        { widescreen: true, chatMaxWidth: preset },
        `已切换宽屏宽度为 ${preset} px。`,
      );
    });
    widthChipButtons.set(preset, chip);
    widthChips.append(chip);
  }
  widthRow.append(widthHead, widthSliderWrap, widthChips);

  const sidebarTidySwitch = createSwitch("侧栏去 Logo 与紧凑整理", config.sidebarTidy, (next) => {
    void commitPatch(
      { sidebarTidy: next },
      next ? "已开启侧栏紧凑整理（受安全闸保护）。" : "已还原官方侧栏头部。",
    );
  });
  const sidebarTidyRow = el("div", "ekdp-tw-row");
  const sidebarTidyCopy = el("div", "ekdp-tw-copy");
  sidebarTidyCopy.append(
    el("span", "ekdp-tw-label", "侧栏去 Logo 与紧凑整理"),
    el("span", "ekdp-tw-hint", "隐藏侧栏品牌 Logo 并对齐顶部操作区；检测到设备选择器等可见控件时安全闸会自动跳过。"),
  );
  sidebarTidyRow.append(sidebarTidyCopy, sidebarTidySwitch);

  layoutCard.append(widescreenRow, widthRow, sidebarTidyRow);

  const accentCard = el("div", "ekdp-tw-card");
  const accentHead = el("div", "ekdp-tw-card-head");
  const accentCurrentPill = el("span", "ekdp-tw-pill");
  accentHead.append(el("h4", "ekdp-tw-card-title", "主题强调色"), accentCurrentPill);
  accentCard.append(accentHead);

  const accentRow = el("div", "ekdp-tw-row ekdp-tw-row-stack");
  accentRow.append(
    el("span", "ekdp-tw-hint", "6 组预设均已针对浅色与深色界面校准对比度；自定义色值仅接受标准 6 位 Hex。"),
  );

  const swatchesGrid = el("div", "ekdp-tw-swatches");
  swatchesGrid.setAttribute("role", "radiogroup");
  swatchesGrid.setAttribute("aria-label", "主题强调色预设");
  const swatchButtons = new Map();

  for (const option of ACCENT_OPTIONS) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ekdp-tw-swatch-btn";
    button.setAttribute("role", "radio");
    button.setAttribute("aria-label", `${option.label}${option.hex ? ` ${option.hex}` : ""}`);

    const dot = el("span", option.id === "default" ? "ekdp-tw-dot is-default" : "ekdp-tw-dot");
    if (option.hex) {
      dot.style.backgroundColor = option.hex;
    }

    const meta = el("span", "ekdp-tw-swatch-meta");
    meta.append(
      el("span", "ekdp-tw-swatch-name", option.label),
      el("span", "ekdp-tw-swatch-hex", option.detail),
    );

    button.append(dot, meta);
    button.addEventListener("click", () => {
      showHexError("");
      void commitPatch(
        { accentPreset: option.id },
        option.id === "default" ? "已恢复官方默认强调色。" : `已切换强调色为「${option.label}」。`,
      );
    });
    swatchButtons.set(option.id, button);
    swatchesGrid.append(button);
  }

  const customHexRow = el("div", "ekdp-tw-custom-hex");
  const colorPicker = document.createElement("input");
  colorPicker.type = "color";
  colorPicker.className = "ekdp-tw-color-picker";
  colorPicker.setAttribute("aria-label", "选择自定义强调色");

  const hexInput = document.createElement("input");
  hexInput.type = "text";
  hexInput.className = "ekdp-tw-hex-input";
  hexInput.placeholder = "#1783ff";
  hexInput.maxLength = 7;
  hexInput.spellcheck = false;
  hexInput.autocomplete = "off";
  hexInput.setAttribute("aria-label", "自定义强调色十六进制值");

  const applyHexBtn = el("button", "ekdp-tw-btn", "应用自定义色");
  applyHexBtn.type = "button";

  const hexErrorEl = el("p", "ekdp-tw-error");
  hexErrorEl.setAttribute("role", "alert");
  hexErrorEl.hidden = true;

  customHexRow.append(el("span", "ekdp-tw-hint", "自定义 Hex："), colorPicker, hexInput, applyHexBtn);
  accentRow.append(swatchesGrid, customHexRow, hexErrorEl);
  accentCard.append(accentRow);

  const typoCard = el("div", "ekdp-tw-card");
  const typoHead = el("div", "ekdp-tw-card-head");
  typoHead.append(el("h4", "ekdp-tw-card-title", "排版与代码阅读"));
  typoCard.append(typoHead);

  const compactSwitch = createSwitch("紧凑排版密度", config.compactDensity, (next) => {
    void commitPatch(
      { compactDensity: next },
      next ? "已开启紧凑排版密度。" : "已恢复标准排版密度。",
    );
  });
  const compactRow = el("div", "ekdp-tw-row");
  const compactCopy = el("div", "ekdp-tw-copy");
  compactCopy.append(
    el("span", "ekdp-tw-label", "紧凑排版密度"),
    el("span", "ekdp-tw-hint", "收紧消息段距、思考块留白与侧栏列表行高，让单屏呈现更多信息。"),
  );
  compactRow.append(compactCopy, compactSwitch);

  const codeScaleRow = el("div", "ekdp-tw-row ekdp-tw-row-stack");
  const codeScaleHead = el("div", "ekdp-tw-row-head");
  const codeScaleCopy = el("div", "ekdp-tw-copy");
  codeScaleCopy.append(
    el("span", "ekdp-tw-label", "代码块字号微调"),
    el("span", "ekdp-tw-hint", "按比例调整对话区代码块与行内代码字号（85%–120%），不影响界面其他区域。"),
  );
  const codeScaleTag = el("span", "ekdp-tw-value-tag");
  codeScaleHead.append(codeScaleCopy, codeScaleTag);

  const codeSliderWrap = el("div", "ekdp-tw-slider-wrap");
  const codeSlider = document.createElement("input");
  codeSlider.type = "range";
  codeSlider.className = "ekdp-tw-range";
  codeSlider.min = "85";
  codeSlider.max = "120";
  codeSlider.step = "1";
  codeSlider.setAttribute("aria-label", "代码块字号缩放百分比");
  codeSliderWrap.append(codeSlider);

  const codeChips = el("div", "ekdp-tw-chips");
  const codeChipButtons = new Map();
  for (const preset of CODE_SCALE_PRESETS) {
    const chip = el("button", "ekdp-tw-chip", `${preset}%`);
    chip.type = "button";
    chip.addEventListener("click", () => {
      void commitPatch(
        { subtleCodeFontScale: preset },
        preset === 100 ? "已恢复代码块默认字号。" : `已将代码块字号调整为 ${preset}%。`,
      );
    });
    codeChipButtons.set(preset, chip);
    codeChips.append(chip);
  }

  const codePreview = el("div", "ekdp-tw-code-preview", "const theme = { accent: '#1783ff', width: 1160 }; // 代码块字号实时预览");
  codeScaleRow.append(codeScaleHead, codeSliderWrap, codeChips, codePreview);
  typoCard.append(compactRow, codeScaleRow);

  const footer = el("div", "ekdp-tw-footer");
  const statusEl = el("p", "ekdp-tw-status", "所有更改实时预览并自动保存。");
  statusEl.setAttribute("role", "status");
  statusEl.setAttribute("aria-live", "polite");

  const resetBtn = el("button", "ekdp-tw-btn", "恢复默认外观");
  resetBtn.type = "button";
  resetBtn.addEventListener("click", () => {
    showHexError("");
    void commitPatch({ ...DEFAULT_CONFIG }, "已一键恢复官方默认外观。");
  });

  footer.append(statusEl, resetBtn);
  root.append(banner, layoutCard, accentCard, typoCard, footer);
  element.append(root);

  function setStatus(text, tone = "neutral") {
    statusEl.dataset.tone = tone;
    statusEl.textContent = text;
  }

  function showHexError(message) {
    hexErrorEl.textContent = message;
    hexErrorEl.hidden = !message;
    hexInput.setAttribute("aria-invalid", message ? "true" : "false");
  }

  function syncControlsFromConfig(preserveHexText = false) {
    const activeCount = countActiveTweaks(config);
    activeCountPill.textContent = activeCount > 0 ? `已启用 ${activeCount} 项微调` : "官方默认外观";
    activeCountPill.classList.toggle("is-active", activeCount > 0);

    widescreenSwitch.setAttribute("aria-checked", String(config.widescreen));
    widthSlider.value = String(config.chatMaxWidth);
    widthValueTag.textContent = `${config.chatMaxWidth} px`;
    widthSliderWrap.classList.toggle("is-muted", !config.widescreen);
    widthHint.textContent = config.widescreen
      ? `当前已放宽至最高 ${config.chatMaxWidth} px（小屏与分栏自动回落）。`
      : "当前未开启宽屏模式；拖动滑块可预设目标宽度。";
    for (const [preset, chip] of widthChipButtons.entries()) {
      chip.setAttribute("aria-pressed", String(config.widescreen && config.chatMaxWidth === preset));
    }

    sidebarTidySwitch.setAttribute("aria-checked", String(config.sidebarTidy));

    for (const [id, btn] of swatchButtons.entries()) {
      btn.setAttribute("aria-checked", String(config.accentPreset === id));
    }
    const matchedOption = ACCENT_OPTIONS.find((item) => item.id === config.accentPreset);
    if (config.accentPreset === "custom" && config.customAccentHex) {
      accentCurrentPill.textContent = `自定义 ${config.customAccentHex}`;
      accentCurrentPill.classList.add("is-active");
    } else if (matchedOption && matchedOption.id !== "default") {
      accentCurrentPill.textContent = `${matchedOption.label} ${matchedOption.hex}`;
      accentCurrentPill.classList.add("is-active");
    } else {
      accentCurrentPill.textContent = "跟随官方";
      accentCurrentPill.classList.remove("is-active");
    }

    const pickerHex = config.customAccentHex || matchedOption?.hex || "#1783ff";
    colorPicker.value = pickerHex;
    if (!preserveHexText) {
      hexInput.value = config.customAccentHex || "";
    }

    compactSwitch.setAttribute("aria-checked", String(config.compactDensity));
    codeSlider.value = String(config.subtleCodeFontScale);
    codeScaleTag.textContent = `${config.subtleCodeFontScale}%`;
    codePreview.style.fontSize = `${((12.5 * config.subtleCodeFontScale) / 100).toFixed(2)}px`;
    for (const [preset, chip] of codeChipButtons.entries()) {
      chip.setAttribute("aria-pressed", String(config.subtleCodeFontScale === preset));
    }

    resetBtn.disabled = isAtDefaults(config);
  }

  function syncSiblingSchemaControls() {
    const schemaHost = element.parentElement?.querySelector?.(".ekdp-schema-header");
    if (!schemaHost) return;
    for (const key of CONFIG_KEYS) {
      const field = schemaHost.querySelector(`[data-ekdp-field-key="${key}"]`);
      if (!field) continue;
      const value = config[key];
      const sw = field.querySelector('button[role="switch"]');
      if (sw && typeof value === "boolean") {
        // The host kit switch keeps real state in a closure; only a genuine
        // click updates it. Setting attributes alone would be overwritten by
        // the next host form save, writing stale values back to storage.
        const alreadyChecked = sw.getAttribute("aria-checked") === String(value);
        if (!alreadyChecked && !sw.disabled && !sw.hasAttribute("disabled")) {
          sw.click();
        } else {
          sw.setAttribute("aria-checked", String(value));
          sw.setAttribute("data-checked", String(value));
          sw.classList.toggle("is-checked", value);
        }
        continue;
      }
      const input = field.querySelector("input, select, textarea");
      if (input) {
        input.value = String(value ?? "");
      }
    }
  }

  async function commitPatch(patch, okMessage, preserveHexText = false, { immediate = false } = {}) {
    // Fold every pending change (including debounced slider dirty values) into
    // one authoritative draft so switching settings never drops unsaved edits.
    config = normalizeConfig({ ...config, ...patch });
    const seq = ++writeSeq;
    for (const key of Object.keys(patch || {})) {
      if (CONFIG_KEYS.includes(key)) {
        dirtySeq.set(key, seq);
      }
    }
    syncControlsFromConfig(preserveHexText);
    dispatchTweaksUpdated(config, !immediate);
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    if (!immediate) {
      persistTimer = setTimeout(() => {
        persistTimer = null;
        if (disposed) return;
        void commitPatch({}, okMessage, preserveHexText, { immediate: true });
      }, 150);
      return;
    }
    const snapshot = { ...config };
    const batchDirtyKeys = new Set(dirtySeq.keys());
    try {
      const result = await writeConfigSnapshot(
        ctx,
        snapshot,
        () => persistedConfig,
        (committed, writtenKeys) => {
          persistedConfig = { ...persistedConfig };
          for (const [key] of writtenKeys) {
            persistedConfig[key] = committed[key];
          }
        },
        batchDirtyKeys,
      );
      for (const key of batchDirtyKeys) {
        if ((dirtySeq.get(key) ?? 0) <= seq) {
          dirtySeq.delete(key);
        }
      }
      if (disposed || seq !== writeSeq) return;
      if (result?.committed) {
        config = normalizeConfig(result.committed);
        syncControlsFromConfig(preserveHexText);
      }
      // The committed snapshot folds in writes from other mounts; the final
      // merged config must reach the renderer too, not only the controls.
      dispatchTweaksUpdated(config, false);
      syncSiblingSchemaControls();
      setStatus(okMessage || "外观微调已保存并实时生效。", "ok");
    } catch (error) {
      const rollbackBase = error?.committedSnapshot ? normalizeConfig(error.committedSnapshot) : { ...persistedConfig };
      persistedConfig = { ...rollbackBase };
      for (const key of batchDirtyKeys) {
        if ((dirtySeq.get(key) ?? 0) <= seq) {
          dirtySeq.delete(key);
        }
      }
      if (disposed || seq !== writeSeq) return;
      config = { ...persistedConfig };
      syncControlsFromConfig();
      dispatchTweaksUpdated(config, false);
      const reason = error instanceof Error ? error.message : String(error);
      if (error?.rollbackFailed) {
        setStatus(`保存失败，且部分已写入配置未能还原，设置可能不一致：${reason}。请重新打开设置页核对各选项。`, "error");
      } else {
        setStatus(`保存失败，已还原：${reason}`, "error");
      }
    }
  }

  function scheduleSliderPersist(patch, okMessage, preserveHexText = false) {
    void commitPatch(patch, okMessage, preserveHexText);
  }

  widthSlider.addEventListener("input", () => {
    const nextWidth = clampInt(widthSlider.value, 840, 1800, DEFAULT_CONFIG.chatMaxWidth);
    scheduleSliderPersist({ chatMaxWidth: nextWidth }, `宽屏最大宽度已更新为 ${nextWidth} px。`);
  });

  codeSlider.addEventListener("input", () => {
    const nextScale = clampInt(codeSlider.value, 85, 120, DEFAULT_CONFIG.subtleCodeFontScale);
    scheduleSliderPersist(
      { subtleCodeFontScale: nextScale },
      nextScale === 100 ? "已恢复代码块默认字号。" : `代码块字号已调整为 ${nextScale}%。`,
    );
  });

  colorPicker.addEventListener("input", () => {
    const picked = sanitizeHex(colorPicker.value);
    if (!picked) return;
    showHexError("");
    hexInput.value = picked;
    scheduleSliderPersist(
      { accentPreset: "custom", customAccentHex: picked },
      `已应用自定义强调色 ${picked}。`,
    );
  });

  function submitHexInput() {
    const raw = hexInput.value.trim();
    if (!raw) {
      showHexError("");
      const nextPreset = config.accentPreset === "custom" ? "default" : config.accentPreset;
      void commitPatch(
        { accentPreset: nextPreset, customAccentHex: "" },
        "已清空自定义强调色。",
      );
      return;
    }
    const normalized = raw.startsWith("#") ? raw : `#${raw}`;
    const valid = sanitizeHex(normalized);
    if (!valid) {
      showHexError("请输入标准 6 位十六进制色值（例如 #1783ff），未通过校验不会写入样式。");
      return;
    }
    showHexError("");
    hexInput.value = valid;
    void commitPatch(
      { accentPreset: "custom", customAccentHex: valid },
      `已应用自定义强调色 ${valid}。`,
    );
  }

  hexInput.addEventListener("input", () => {
    const raw = hexInput.value.trim();
    if (!raw) {
      showHexError("");
      return;
    }
    const candidate = raw.startsWith("#") ? raw : `#${raw}`;
    if (HEX_COLOR_RE.test(candidate)) {
      const lower = candidate.toLowerCase();
      showHexError("");
      colorPicker.value = lower;
      scheduleSliderPersist(
        { accentPreset: "custom", customAccentHex: lower },
        `已应用自定义强调色 ${lower}。`,
        true,
      );
    }
  });

  hexInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      submitHexInput();
    }
  });

  applyHexBtn.addEventListener("click", () => {
    submitHexInput();
  });

  function onExternalUpdate(event) {
    if (disposed || event?.detail?.source === "settings") return;
    const next = event?.detail?.config;
    if (next && typeof next === "object") {
      config = normalizeConfig(next);
      persistedConfig = { ...config };
      if (persistState.inFlightCount === 0) {
        persistState.committed = { ...config };
      }
      dirtySeq.clear();
      syncControlsFromConfig();
    }
  }
  globalThis.addEventListener?.(UPDATED_EVENT, onExternalUpdate);

  // Sync when the user saves through the host-rendered settingsSchema form above.
  const schemaStatus = element.parentElement?.querySelector?.(".ekdp-schema-header .ekdp-kit-schema-status");
  if (schemaStatus && typeof MutationObserver === "function") {
    schemaObserver = new MutationObserver(() => {
      if (disposed || !schemaStatus.classList.contains("is-success")) return;
      void readConfig(ctx).then((fresh) => {
        if (disposed) return;
        config = fresh;
        persistedConfig = { ...fresh };
        if (persistState.inFlightCount === 0) {
          persistState.committed = { ...fresh };
        }
        dirtySeq.clear();
        syncControlsFromConfig();
        dispatchTweaksUpdated(config, false);
      });
    });
    schemaObserver.observe(schemaStatus, { attributes: true, attributeFilter: ["class"], childList: true });
  }

  syncControlsFromConfig();
  return cleanup;
}

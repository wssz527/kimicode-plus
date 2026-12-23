export const HUD_EXPANDED_WIDTH = 376;
// Include both 24px controls, their gap and the 16px drag grip.
export const HUD_COLLAPSED_WIDTH = 272;
export const HUD_COLLAPSED_SUSPECTED_WIDTH = 324;
export const HUD_COLLAPSED_DISCONNECTED_WIDTH = 208;
export const HUD_COMPACT_HEIGHT = 40;
export const HUD_LEGACY_MIN_HEIGHT = 84;
export const HUD_COMPACT_EXPANDED_MIN_HEIGHT = 80;
export const HUD_EXPANDED_MAX_HEIGHT = 380;
export const HUD_MAX_VISIBLE_CARDS = 4;
export const HUD_RESIZE_EPSILON_PX = 2;
export const HUD_RESIZE_DEBOUNCE_MS = 60;
export const HUD_CONTENT_PADDING_Y = 6;
export const HUD_CONTENT_GAP = 6;
export function hasHostFeature(ctx, feature) {
  return Array.isArray(ctx?.host?.features) && ctx.host.features.includes(feature);
}

export function resolveCollapsedLayoutMode({ supportsCompact = false, actualHeight = 0 } = {}) {
  if (!supportsCompact) return "centered";
  if (Number.isFinite(actualHeight) && actualHeight > HUD_COMPACT_HEIGHT + 4) {
    return "centered";
  }
  return "compact";
}

function safeGetComputedStyle(el) {
  if (!el || typeof globalThis.getComputedStyle !== "function") return null;
  try {
    return globalThis.getComputedStyle(el);
  } catch {
    return null;
  }
}

function parseCssPx(value, fallback) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function measureHudTargetHeight(root, {
  collapsed = false,
  supportsCompact = false,
  observedHeights = null,
} = {}) {
  if (collapsed) {
    return supportsCompact ? HUD_COMPACT_HEIGHT : HUD_LEGACY_MIN_HEIGHT;
  }
  if (!root) return 0;

  const barEl = root.querySelector?.(".ekdp-ck-hud-bar") || null;
  const contentEl = root.querySelector?.(".ekdp-ck-hud-content") || root.querySelector?.(".ekdp-ck-hud-body") || null;
  if (!contentEl) return 0;

  const readHeight = node => {
    if (!node) return 0;
    const rect = typeof node.getBoundingClientRect === "function" ? node.getBoundingClientRect() : null;
    if (rect && Number.isFinite(rect.height) && rect.height > 0) return rect.height;
    if (Number.isFinite(node.offsetHeight) && node.offsetHeight > 0) return node.offsetHeight;
    const observed = observedHeights?.get?.(node);
    if (Number.isFinite(observed) && observed > 0) return observed;
    if (Number.isFinite(node.scrollHeight) && node.scrollHeight > 0) return node.scrollHeight;
    return 0;
  };

  const cs = safeGetComputedStyle(contentEl);
  const padTop = parseCssPx(cs?.paddingTop, HUD_CONTENT_PADDING_Y);
  const padBottom = parseCssPx(cs?.paddingBottom, HUD_CONTENT_PADDING_Y);
  const gap = parseCssPx(cs?.rowGap || cs?.gap, HUD_CONTENT_GAP);

  const rootCs = safeGetComputedStyle(root);
  const borderY = rootCs
    ? parseCssPx(rootCs.borderTopWidth, 1) + parseCssPx(rootCs.borderBottomWidth, 1)
    : 2;

  const barMeasured = readHeight(barEl);
  const barHeight = barMeasured > 0 ? barMeasured : HUD_COMPACT_HEIGHT;

  const items = typeof contentEl.querySelectorAll === "function"
    ? Array.from(contentEl.querySelectorAll(".ekdp-ck-hud-item"))
    : [];

  let bodyHeight = 0;
  if (items.length > HUD_MAX_VISIBLE_CARDS) {
    const fourth = items[HUD_MAX_VISIBLE_CARDS - 1];
    const contentRect = typeof contentEl.getBoundingClientRect === "function" ? contentEl.getBoundingClientRect() : null;
    const fourthRect = typeof fourth.getBoundingClientRect === "function" ? fourth.getBoundingClientRect() : null;
    if (
      contentRect && fourthRect
      && Number.isFinite(contentRect.top)
      && Number.isFinite(fourthRect.bottom)
      && fourthRect.height > 0
      && fourthRect.bottom > contentRect.top
    ) {
      bodyHeight = (fourthRect.bottom - contentRect.top) + padBottom;
    } else if (
      Number.isFinite(fourth.offsetTop)
      && fourth.offsetTop > 0
      && Number.isFinite(fourth.offsetHeight)
      && fourth.offsetHeight > 0
    ) {
      bodyHeight = fourth.offsetTop + fourth.offsetHeight + padBottom;
    } else {
      const noticeEl = contentEl.querySelector?.(".ekdp-ck-hud-notice") || null;
      const noticeHeight = readHeight(noticeEl);
      let cardsHeight = 0;
      let measuredCards = 0;
      for (let i = 0; i < HUD_MAX_VISIBLE_CARDS; i += 1) {
        const h = readHeight(items[i]);
        if (h > 0) {
          cardsHeight += h;
          measuredCards += 1;
        }
      }
      if (measuredCards === HUD_MAX_VISIBLE_CARDS) {
        const noticeBlock = noticeHeight > 0 ? noticeHeight + gap : 0;
        bodyHeight = padTop + noticeBlock + cardsHeight + gap * (HUD_MAX_VISIBLE_CARDS - 1) + padBottom;
      } else {
        const totalMeasured = readHeight(contentEl);
        if (totalMeasured > 0) {
          const noticeBlock = noticeHeight > 0 ? noticeHeight + gap : 0;
          const innerTotal = Math.max(0, totalMeasured - padTop - padBottom - noticeBlock);
          const perCard = innerTotal / items.length;
          bodyHeight = padTop + noticeBlock + perCard * HUD_MAX_VISIBLE_CARDS + padBottom;
        }
      }
    }
  } else {
    bodyHeight = readHeight(contentEl);
    if (bodyHeight <= 0) {
      const kids = Array.from(contentEl.children || []);
      let sum = 0;
      let count = 0;
      for (const kid of kids) {
        const h = readHeight(kid);
        if (h > 0) {
          sum += h;
          count += 1;
        }
      }
      if (count > 0) {
        bodyHeight = padTop + sum + gap * Math.max(0, count - 1) + padBottom;
      }
    }
  }

  if (bodyHeight <= 0) return 0;

  const rawTotal = Math.ceil(barHeight + bodyHeight + borderY);
  const minHeight = supportsCompact ? HUD_COMPACT_EXPANDED_MIN_HEIGHT : HUD_LEGACY_MIN_HEIGHT;
  return Math.max(minHeight, Math.min(HUD_EXPANDED_MAX_HEIGHT, rawTotal));
}

export function isNativeHudSurface(ctx, rootEl) {
  if (ctx?.plugin?.surface === "hud") return true;
  if (rootEl?.dataset?.ekdpHud === "true") return true;
  if (rootEl?.closest?.('[data-ekdp-hud="true"]')) return true;
  const doc = rootEl?.ownerDocument || (typeof document !== "undefined" ? document : null);
  if (doc?.documentElement?.dataset?.ekdpHud === "true") return true;
  if (doc?.body?.dataset?.ekdpHud === "true") return true;
  if (
    ctx?.plugin?.surface === "popout"
    && typeof window !== "undefined"
    && Number.isFinite(window.innerWidth)
    && Number.isFinite(window.innerHeight)
    && window.innerWidth <= 580
    && window.innerHeight <= 380
  ) {
    return true;
  }
  return false;
}

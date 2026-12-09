import { warnOnce } from "../utils/dom.js";

export function getHostDomObserver() {
  try {
    return globalThis[Symbol.for("ekdp.dom-observer.v1")] || null;
  } catch {
    return null;
  }
}

// Single observation channel: the host bus owns MutationObservers and the
// data-ekdp-managed filter. Subscribers only ever receive unmanaged records.
// A missing bus is diagnosed loudly and stays retryable on the next call —
// it never silences features behind a permanent degradation.
export function observeHostDom(options, callback) {
  const bus = getHostDomObserver();
  if (typeof bus?.observe !== "function") {
    warnOnce(
      "host-dom-observer-bus",
      "宿主共享 DOM 观察总线 ekdp.dom-observer.v1 不可用（需 0.2.23+ 核心）：语义锚点与样式自愈降级为事件补偿，功能保持可重试",
    );
    return null;
  }
  try {
    const dispose = bus.observe(options, callback);
    return typeof dispose === "function" ? dispose : null;
  } catch (error) {
    warnOnce("host-dom-observer-bus-error", `宿主 DOM 观察总线订阅失败，将在下次同步时重试：${error?.message || error}`);
    return null;
  }
}

export function isVisibleDocument(docProvider = () => globalThis.document) {
  const doc = docProvider();
  return Boolean(doc && doc.hidden !== true && doc.visibilityState !== "hidden");
}

export function hasDocumentFocus(docProvider = () => globalThis.document) {
  const doc = docProvider();
  // Standard Document API only: Window has no hasFocus, so a missing method
  // (non-browser embedding) must not be treated as "blurred".
  if (!doc || typeof doc.hasFocus !== "function") return true;
  return doc.hasFocus() !== false;
}

export function shouldAnimate(docProvider = () => globalThis.document) {
  return isVisibleDocument(docProvider) && hasDocumentFocus(docProvider);
}

export function setLayerPaused(layer, paused) {
  if (!layer) return;
  layer.dataset.paused = paused ? "1" : "0";
  if (layer.hasAttribute?.("data-ekdp-skin-particles") || layer.hasAttribute?.("data-ekdp-composer-fx")) layer.hidden = paused;
}

/* 由 plugins/context-images-src/build/bundle.mjs 生成 */

// plugins/context-images-src/src/styles/context-images.css
var context_images_default = ".ekd-side-strip{display:flex;align-items:center;gap:4px;flex:0 1 auto;min-width:0;max-width:45%;margin-inline-start:auto;height:20px;line-height:1;cursor:default}\n:is(.tool-line,.activity-run):has(> .ekd-side-strip){display:grid;grid-template-columns:minmax(0,1fr) fit-content(45%);column-gap:8px;align-items:center}\n:is(.tool-line,.activity-run):has(> .ekd-side-strip)>:not(.tl-head,.ar-head,.ar-top,.ekd-side-strip){grid-column:1/-1}\n:is(.tool-line,.activity-run)>.ekd-side-strip{grid-column:2;grid-row:1;max-width:100%}\n.ekd-side-strip .st-thumb{position:relative;display:block;box-sizing:border-box;padding:0;min-width:0;height:20px;border:1px solid var(--color-line,rgba(128,128,128,.3));border-radius:4px;overflow:hidden;background:var(--color-surface-sunken,rgba(128,128,128,.14));cursor:zoom-in;flex:0 1 auto}\n.ekd-side-strip .st-thumb:hover{border-color:var(--color-accent,#2563eb)}\n.ekd-side-strip .st-thumb:focus-visible{outline:none;box-shadow:0 0 0 2px color-mix(in srgb,var(--color-accent,#2563eb) 60%,transparent)}\n.ekd-side-strip .st-thumb img{display:block;width:100%;height:100%;object-fit:cover;object-position:top center}\n.ekd-side-strip .st-thumb.is-error{border-color:var(--color-danger,#c64b52)}\n.ekd-side-strip .st-thumb.is-error img{opacity:.25}\n.ekd-side-strip .st-err{position:absolute;top:2px;right:2px;min-width:13px;height:13px;padding:0 3px;border-radius:999px;background:var(--color-danger,#c64b52);color:#fff;font:700 9px/13px var(--font-ui,system-ui);text-align:center;pointer-events:none;z-index:2}\n.ekd-side-strip .st-single{width:36px}\n.ekd-side-strip .st-item{width:30px}\n.ekd-side-strip .st-veil{position:absolute;inset:0;background:rgba(15,17,21,.64);color:#fff;font-size:10px;font-weight:600;display:flex;align-items:center;justify-content:center;line-height:1;z-index:1}\n.ekd-ctx-float-root{display:contents;pointer-events:none}\n.ekd-hover-card{position:fixed;z-index:9570;width:256px;padding:5px;background:var(--color-surface-raised,var(--color-bg,#222));border:1px solid var(--color-line,rgba(128,128,128,.35));border-radius:9px;box-shadow:0 10px 30px rgba(0,0,0,.28);pointer-events:none;display:none}\n.ekd-hover-card img{display:block;width:100%;max-height:min(320px,45vh);object-fit:contain;border-radius:5px}\n.ekd-hover-card .cap{font:11px/1.4 var(--font-ui,system-ui);color:var(--color-text-muted,#999);padding:4px 2px 0;display:flex;justify-content:space-between;gap:8px}\n.ekd-img-lb{position:fixed;inset:0;z-index:9560;background:rgba(12,12,15,.86);display:flex;align-items:center;justify-content:center;pointer-events:auto;-webkit-app-region:no-drag;outline:none}\n.ekd-img-lb .lb-stage{width:88vw;height:76vh;display:flex;align-items:center;justify-content:center;position:relative}\n.ekd-img-lb .lb-img{max-width:100%;max-height:100%;object-fit:contain;border-radius:8px;box-shadow:0 18px 60px rgba(0,0,0,.45);background:#151518}\n.ekd-img-lb .lb-status{color:rgba(255,255,255,.78);font:13px/1.5 var(--font-ui,system-ui);padding:8px 14px;border-radius:8px;background:rgba(32,33,38,.88)}\n.ekd-img-lb .lb-bar{position:fixed;top:16px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;background:rgba(32,33,38,.94);border:1px solid rgba(255,255,255,.14);border-radius:999px;padding:6px 12px;color:#eee;font:12.5px/1.4 var(--font-ui,system-ui)}\n.ekd-img-lb .lb-btn{border:1px solid rgba(255,255,255,.18);background:rgba(48,49,56,.95);color:#fff;border-radius:999px;padding:5px 11px;font-size:12px;cursor:pointer}\n.ekd-img-lb .lb-btn:hover{background:rgba(72,74,84,.95)}\n.ekd-img-lb .lb-btn:focus-visible{outline:none;box-shadow:0 0 0 2px var(--color-accent,#2563eb)}\n.ekd-img-lb .lb-close{position:fixed;top:16px;right:20px}\n.ekd-img-lb .lb-arrow{position:fixed;top:50%;transform:translateY(-50%);width:38px;height:38px;padding:0;border-radius:50%;font-size:20px}\n.ekd-img-lb .lb-prev{left:20px}.ekd-img-lb .lb-next{right:20px}\n.ekd-img-lb .lb-cap{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);color:rgba(255,255,255,.85);font:12px/1.4 var(--font-ui,system-ui);max-width:80vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}\n.ekd-img-lb .lb-hint{position:fixed;bottom:38px;left:50%;transform:translateX(-50%);color:rgba(255,255,255,.55);font:11px/1.4 var(--font-ui,system-ui)}\n";

// plugins/context-images-src/src/ui/controller.js
var NATIVE_IMAGE_TOOL_RE = /^read(?:[_-]?media(?:[_-]?file)?)?$/i;
var SAFE_DATA_IMAGE_RE = /^data:(image\/(?:png|jpeg|jpg|gif|webp|bmp|avif));base64,/i;
var KNOWN_IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp|avif)$/i;
var SPARE_LIMIT = 80;
var REFRESH_MIN_MS = 5e3;
var REFRESH_IDLE_MS = 15e3;
var LIVE_REFRESH_MIN_MS = 1500;
var INIT_RETRY_MS = 1500;
var FAIL_BACKOFF_MAX_MS = 6e4;
var DEFAULT_FULL_CACHE_ENTRIES = 24;
var DEFAULT_FULL_CACHE_BYTES = 64 * 1024 * 1024;
var DOM_OBSERVER_KEY = /* @__PURE__ */ Symbol.for("ekdp.dom-observer.v1");
var AMBIGUOUS_TURN = /* @__PURE__ */ Symbol("ambiguous-turn");
var MIME_EXT_MAP = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/webp": ".webp",
  "image/gif": ".gif",
  "image/bmp": ".bmp",
  "image/avif": ".avif"
};
function isNativeImageTool(name) {
  const n = String(name || "").trim();
  return NATIVE_IMAGE_TOOL_RE.test(n) || n === "mcp__desktop_browser__run";
}
function parseSessionIdFromWindow(win) {
  try {
    const pathname = win && win.location && win.location.pathname || typeof location !== "undefined" && location && location.pathname || "";
    const m = String(pathname).match(/\/sessions\/([^/?#]+)/);
    if (m) return decodeURIComponent(m[1] || "").trim();
  } catch {
  }
  return "";
}
function stripTurnSuffix(id) {
  const s = String(id || "").trim();
  const m = /^(.+):\d+$/.exec(s);
  return m ? m[1] : "";
}
function isMsgLikeId(id) {
  return /^msg_/i.test(String(id || "").trim());
}
function isPermissionDeniedError(err) {
  if (!err) return false;
  const code = String(err.code || "").trim();
  if (code === "PLUGIN_CAPABILITY_DENIED") return true;
  return String(err.message || "").includes("PLUGIN_CAPABILITY_DENIED");
}
function nextBackoffDelay(failCount) {
  const shift = Math.min(Math.max(0, failCount - 1), 6);
  return Math.min(FAIL_BACKOFF_MAX_MS, INIT_RETRY_MS * (1 << shift));
}
function turnAssistantOrigin(turn) {
  const items = turn && Array.isArray(turn.items) ? turn.items : [];
  let sawLeadingUser = false;
  for (const it of items) {
    if (!it) continue;
    if (it.type === "user_message") {
      sawLeadingUser = true;
      continue;
    }
    return sawLeadingUser && typeof it.index === "number" ? it.index : 0;
  }
  return 0;
}
function mediaKey(m) {
  if (m && m.file_id) return String(m.file_id).trim();
  const u = m && typeof m.url === "string" ? m.url : "";
  if (u.startsWith("kimi-file://")) return u.slice(12).split("?")[0] || "";
  return "";
}
function parseSafeDataImage(url) {
  if (typeof url !== "string") return null;
  const m = SAFE_DATA_IMAGE_RE.exec(url);
  if (!m) return null;
  const mime = m[1].toLowerCase() === "image/jpg" ? "image/jpeg" : m[1].toLowerCase();
  return { url, mimeType: mime };
}
var inlineRevision = 0;
function decodeBase64Bytes(b64) {
  if (typeof Uint8Array.fromBase64 === "function") {
    try {
      return Uint8Array.fromBase64(b64);
    } catch {
    }
  }
  const bin = atob(b64);
  const len = bin.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}
function itemImages(it, previous) {
  if (!it) return [];
  if (Array.isArray(it._imgs)) return it._imgs;
  if (!Array.isArray(it.media)) return [];
  const out = [];
  for (let i = 0; i < it.media.length; i++) {
    const m = it.media[i];
    if (!m || (m.kind || "image") !== "image") continue;
    const fid = mediaKey(m);
    if (fid) {
      out.push({ key: "f:" + fid, fileId: fid, label: it.name || "图片" });
      continue;
    }
    const safe = parseSafeDataImage(m.url);
    if (safe) {
      const old = previous?._imgs?.[out.length];
      out.push({
        key: old?.dataUrl === safe.url ? old.key : `d:${++inlineRevision}`,
        fileId: "",
        dataUrl: safe.url,
        mimeType: safe.mimeType,
        label: it.name || "图片"
      });
    }
  }
  return out;
}
function turnContentSignature(t) {
  const items = Array.isArray(t && t.items) ? t.items : [];
  const parts = [String(t && t.turnId || ""), String(t && t.ordinal != null ? t.ordinal : "")];
  for (const it of items) {
    if (!it) continue;
    const imgs = itemImages(it);
    const mediaSig = imgs.length ? imgs.map((x) => x.key).join(",") : "";
    parts.push(`${it.index}|${it.id || ""}|${it.type || ""}|${it.name || ""}|${mediaSig}`);
  }
  return parts.join("");
}
function isRowOpen(row) {
  if (!row) return false;
  if (row.classList && row.classList.contains("open")) return true;
  const tlHead = row.querySelector(":scope > .tl-head") || row.querySelector(".tl-head");
  return Boolean(
    tlHead && (tlHead.getAttribute("aria-expanded") === "true" || tlHead.classList && tlHead.classList.contains("open"))
  );
}
function rowBodyHeight(row) {
  const body = row.querySelector(":scope > .tl-body") || row.querySelector(".tl-body");
  if (!body || body.isConnected === false) return 0;
  return body.getBoundingClientRect().height || 0;
}
function groupIsOpen(ar, head) {
  return Boolean(
    ar.classList && ar.classList.contains("open") || head && (head.getAttribute("aria-expanded") === "true" || head.classList && head.classList.contains("open"))
  );
}
function sanitizeDownloadName(label, mimeType) {
  const ext = MIME_EXT_MAP[String(mimeType || "").toLowerCase()] || ".png";
  const cleaned = String(label || "image").trim().replace(/[\\/:*?"<>|\x00-\x1f]+/g, "_").replace(/^\.+/, "");
  const base = cleaned || "image";
  if (KNOWN_IMAGE_EXT_RE.test(base)) {
    return base.replace(KNOWN_IMAGE_EXT_RE, ext);
  }
  return base + ext;
}
function hasManagedNode(node) {
  for (let cur = node; cur; cur = cur.parentNode || cur.parentElement) {
    if (typeof cur.getAttribute === "function" && cur.getAttribute("data-ekdp-managed") === "true") {
      return true;
    }
  }
  return false;
}
function getSharedDomObserver() {
  try {
    const bus = globalThis[DOM_OBSERVER_KEY];
    return bus && typeof bus.observe === "function" ? bus : null;
  } catch {
    return null;
  }
}
function isElementInForeignHost(el) {
  return Boolean(el && el.closest && el.closest(".ekd-session-host, .ekdp-main-pane"));
}
function createContextImages(opts = {}) {
  const doc = opts.doc || document;
  const win = opts.win || window;
  const pollMs = opts.pollMs ?? 800;
  const fullCacheMaxEntries = opts.fullCacheMaxEntries ?? DEFAULT_FULL_CACHE_ENTRIES;
  const fullCacheMaxBytes = opts.fullCacheMaxBytes ?? DEFAULT_FULL_CACHE_BYTES;
  const getSessionId = opts.getSessionId || (() => parseSessionIdFromWindow(win));
  const callAction = opts.callAction;
  let floatLayer = null;
  let observedChat = null;
  let stopChatObserver = null;
  const strips = /* @__PURE__ */ new Map();
  const spare = /* @__PURE__ */ new Map();
  const itemMap = /* @__PURE__ */ new Map();
  const itemTurnMap = /* @__PURE__ */ new Map();
  const turnMap = /* @__PURE__ */ new Map();
  const turnsByOrdinal = /* @__PURE__ */ new Map();
  const turnSigMap = /* @__PURE__ */ new Map();
  const turnBaseMap = /* @__PURE__ */ new Map();
  const turnIndex = /* @__PURE__ */ new Map();
  const domTurnCache = /* @__PURE__ */ new Map();
  const fullCache = /* @__PURE__ */ new Map();
  const thumbDataUrls = /* @__PURE__ */ new Map();
  const inflight = /* @__PURE__ */ new Map();
  const wasOpenRows = /* @__PURE__ */ new WeakSet();
  let latestPageTurnIds = /* @__PURE__ */ new Set();
  let fullCacheBytes = 0;
  const mediaQueue = [];
  let mediaActive = 0;
  function makeStaleError() {
    const err = new Error("stale-request");
    err.code = "STALE_SESSION";
    return err;
  }
  function drainQueue() {
    while (mediaActive < 6 && mediaQueue.length > 0) {
      const next = mediaQueue.shift();
      if (!next) break;
      if (disposed || next.epoch !== sessionEpoch) {
        next.reject(makeStaleError());
        continue;
      }
      mediaActive++;
      Promise.resolve().then(next.run).then(next.resolve, next.reject).finally(() => {
        mediaActive--;
        drainQueue();
      });
    }
  }
  function withMediaSlot(epoch, run) {
    return new Promise((resolve, reject) => {
      if (disposed || epoch !== sessionEpoch) {
        reject(makeStaleError());
        return;
      }
      mediaQueue.push({ epoch, run, resolve, reject });
      drainQueue();
    });
  }
  function flushStaleQueue() {
    for (let i = mediaQueue.length - 1; i >= 0; i--) {
      if (disposed || mediaQueue[i].epoch !== sessionEpoch) {
        const [dropped] = mediaQueue.splice(i, 1);
        dropped.reject(makeStaleError());
      }
    }
  }
  let started = false;
  let disposed = false;
  let pollTimer = null;
  let syncFrame = null;
  let sessionEpoch = 0;
  let loadingSession = "";
  let hasMore = false;
  let nextBefore = null;
  let nextBeforeKnown = false;
  let initialPageLoaded = false;
  let lastInitAttemptAt = 0;
  let pageFailCount = 0;
  let nextPageRetryAt = 0;
  let latestFailCount = 0;
  let nextLatestRetryAt = 0;
  let lastMissingSig = "";
  let capabilityDenied = false;
  let loadingPage = false;
  let fetchingLatest = false;
  let lastLatestAt = 0;
  let idleRefreshCount = 0;
  let hoverEl = null;
  let hoverImg = null;
  let hoverTimer = null;
  let hoverAnchorBtn = null;
  let lbEl = null;
  let lbItems = [];
  let lbIdx = 0;
  let lbSeq = 0;
  let lbPrevFocus = null;
  let activeLbCacheKey = "";
  let lbEphemeralUrl = "";
  let lbLoaded = null;
  let lastHoverKey = "";
  let modalOpen = false;
  let modalTimer = null;
  const observerDisposers = [];
  function isDocHidden() {
    return doc.hidden === true || doc.visibilityState === "hidden";
  }
  function cacheKey(sid, itemKey) {
    return sid + "\0" + itemKey;
  }
  function mark(el) {
    try {
      el.setAttribute("data-ekdp-managed", "true");
      el.setAttribute("data-ekdp-owned", "");
      el.setAttribute("data-ekdp-plugin", "kimicode-plus.context-images");
    } catch {
    }
    return el;
  }
  function ensureFloatLayer() {
    if (!floatLayer) {
      floatLayer = mark(doc.createElement("div"));
      floatLayer.className = "ekd-ctx-float-root";
      floatLayer.setAttribute("data-ekd-ctx-float-root", "true");
      floatLayer.addEventListener("click", (ev) => ev.stopPropagation());
      floatLayer.addEventListener("pointerdown", (ev) => ev.stopPropagation());
    }
    if (floatLayer.parentElement !== doc.body) doc.body.append(floatLayer);
  }
  function observeChat(chat) {
    if (chat === observedChat) return;
    stopChatObserver?.();
    stopChatObserver = null;
    observedChat = chat;
    const bus = opts.domObserver || getSharedDomObserver();
    if (!chat || !bus?.observe) return;
    const structure = ".activity-run, .ar-top, .ar-head, .tool-line, .tl-head, .tl-body, .history-row, .block-list";
    const affectsRows = (node) => node.matches?.(structure) || node.querySelector?.(structure);
    const lostStrip = (node) => !node.isConnected && node.matches?.(".ekd-side-strip") && strips.get(node.getAttribute("data-ekd-ctx-key"))?.el === node;
    stopChatObserver = bus.observe({
      target: chat,
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "aria-expanded", "data-turn-id", "data-history-key", "data-block-key", "data-scroll-anchor-id"]
    }, (records) => {
      if (disposed || isDocHidden() || observedChat !== chat) return;
      for (const record of records) {
        if (record.type === "attributes") {
          if (record.attributeName === "data-turn-id" || record.target.matches(structure)) return scheduleSync();
          continue;
        }
        if (record.target?.closest?.(".tl-body, pre, code")) continue;
        for (const node of record.removedNodes) {
          if (lostStrip(node)) {
            hideHover();
            return scheduleSync();
          }
          if (affectsRows(node)) return scheduleSync();
        }
        for (const node of record.addedNodes) {
          if (affectsRows(node)) return scheduleSync();
        }
      }
    });
  }
  function isBoxVisible(el) {
    if (!el || el.isConnected === false) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function hasBlockingModal() {
    const docEl = doc.documentElement;
    if (docEl && typeof docEl.getAttribute === "function") {
      if (docEl.getAttribute("data-ekdp-dialog-open") === "1" || docEl.getAttribute("data-ekdp-main-page") === "1") {
        return true;
      }
    }
    if (isBoxVisible(doc.querySelector(".settings-dialog"))) return true;
    if (isBoxVisible(doc.querySelector(".ekd-session-host"))) return true;
    for (const el of Array.from(doc.querySelectorAll(
      '.ui-dialog__overlay, .wizard, dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"]'
    ))) {
      if (el.classList && el.classList.contains("ekd-img-lb")) continue;
      if (el.closest && el.closest(".ekd-ctx-float-root")) continue;
      if (isBoxVisible(el)) return true;
    }
    return false;
  }
  function checkModal(fromSync = false) {
    if (disposed) return modalOpen;
    const open = hasBlockingModal();
    if (open === modalOpen) return modalOpen;
    modalOpen = open;
    for (const entry of strips.values()) entry.el.style.visibility = open ? "hidden" : "";
    if (open) {
      hideHover();
      closeLightbox();
    } else if (!fromSync) {
      sync();
    }
    return modalOpen;
  }
  function scheduleModalCheck(delayMs = 60) {
    if (disposed) return;
    if (modalTimer !== null) clearTimeout(modalTimer);
    modalTimer = setTimeout(() => {
      modalTimer = null;
      checkModal(false);
    }, delayMs);
  }
  function evictMap(map, max, onEvict) {
    while (map.size > max) {
      const k = map.keys().next().value;
      const v = map.get(k);
      map.delete(k);
      if (v !== void 0 && onEvict) onEvict(v);
    }
  }
  function evictFullCache(protectedKey = "") {
    for (const [k, v] of fullCache) {
      if (fullCache.size <= fullCacheMaxEntries && fullCacheBytes <= fullCacheMaxBytes) break;
      if (k === activeLbCacheKey || k === protectedKey) continue;
      fullCache.delete(k);
      fullCacheBytes = Math.max(0, fullCacheBytes - (v && v.bytes || 0));
      if (v && v.url) URL.revokeObjectURL(v.url);
    }
  }
  async function loadThumb(item, sid, epoch) {
    if (item.dataUrl) return item.dataUrl;
    if (!sid || !item.fileId) throw new Error("missing-media-id");
    const cKey = cacheKey(sid, item.key);
    const cached = thumbDataUrls.get(cKey);
    if (cached) return cached;
    const iKey = `${epoch}\0${cKey}:t`;
    if (inflight.has(iKey)) return inflight.get(iKey);
    const p = (async () => {
      const res = await withMediaSlot(epoch, () => {
        if (disposed || epoch !== sessionEpoch) throw makeStaleError();
        return callAction("sessions.mediaImage", { id: sid, fileId: item.fileId, thumb: true });
      });
      if (disposed || epoch !== sessionEpoch) throw makeStaleError();
      const b64 = String(res && res.base64 || "");
      if (!b64) throw new Error("empty-thumb");
      const url = `data:${res && res.mimeType || "image/jpeg"};base64,${b64}`;
      thumbDataUrls.set(cKey, url);
      evictMap(thumbDataUrls, 160);
      return url;
    })();
    inflight.set(iKey, p);
    try {
      return await p;
    } finally {
      if (inflight.get(iKey) === p) inflight.delete(iKey);
    }
  }
  async function loadFull(item, sid, epoch, isStillWanted = null) {
    if (item.dataUrl) {
      return { url: item.dataUrl, mimeType: item.mimeType || "image/png", bytes: 0, ephemeral: false };
    }
    if (!sid || !item.fileId) throw new Error("missing-media-id");
    const cKey = cacheKey(sid, item.key);
    if (fullCache.has(cKey)) {
      const v = fullCache.get(cKey);
      fullCache.delete(cKey);
      fullCache.set(cKey, v);
      return v;
    }
    const iKey = `${epoch}\0${cKey}:f`;
    const wantCheck = typeof isStillWanted === "function" ? isStillWanted : () => true;
    const finalize = (raw) => {
      if (!raw || !raw.ephemeral) return raw;
      if (disposed || epoch !== sessionEpoch || !wantCheck()) throw makeStaleError();
      const url = URL.createObjectURL(new Blob([raw.bytesBuf], { type: raw.mimeType }));
      if (disposed || epoch !== sessionEpoch || !wantCheck()) {
        URL.revokeObjectURL(url);
        throw makeStaleError();
      }
      return { url, mimeType: raw.mimeType, bytes: raw.bytes, ephemeral: true };
    };
    const existing = inflight.get(iKey);
    if (existing && existing.promise) {
      existing.waiters.add(wantCheck);
      try {
        return finalize(await existing.promise);
      } finally {
        existing.waiters.delete(wantCheck);
      }
    }
    const waiters = /* @__PURE__ */ new Set([wantCheck]);
    const anyWanted = () => {
      for (const fn of waiters) {
        try {
          if (fn()) return true;
        } catch {
        }
      }
      return false;
    };
    const p = (async () => {
      const res = await withMediaSlot(epoch, () => {
        if (disposed || epoch !== sessionEpoch || !anyWanted()) throw makeStaleError();
        return callAction("sessions.mediaImage", { id: sid, fileId: item.fileId, thumb: false });
      });
      if (disposed || epoch !== sessionEpoch || !anyWanted()) throw makeStaleError();
      const mime = String(res && res.mimeType || "image/png").toLowerCase();
      const b64 = String(res && res.base64 || "");
      if (!b64) throw new Error("empty-image");
      const bytes = decodeBase64Bytes(b64);
      if (disposed || epoch !== sessionEpoch || !anyWanted()) throw makeStaleError();
      const byteLen = bytes.byteLength;
      if (byteLen > fullCacheMaxBytes) {
        return { url: "", bytesBuf: bytes, mimeType: mime, bytes: byteLen, ephemeral: true };
      }
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
      if (disposed || epoch !== sessionEpoch || !anyWanted()) {
        URL.revokeObjectURL(url);
        throw makeStaleError();
      }
      const value = { url, mimeType: mime, bytes: byteLen, ephemeral: false };
      fullCache.set(cKey, value);
      fullCacheBytes += byteLen;
      evictFullCache(cKey);
      return value;
    })();
    const record = { promise: p, waiters };
    inflight.set(iKey, record);
    try {
      return finalize(await p);
    } finally {
      waiters.delete(wantCheck);
      if (inflight.get(iKey) === record) inflight.delete(iKey);
    }
  }
  function thumbTitle(item, idx, total, veil, failed) {
    if (failed) return `${item.label} · 缩略图加载失败，点击查看原图`;
    return item.label + (veil ? ` · 查看其余图片（共 ${total} 张）` : ` · 第 ${idx + 1} / ${total} 张`);
  }
  function setButtonError(btn, item, idx, total, veil, failed) {
    const title = thumbTitle(item, idx, total, veil, failed);
    btn.title = title;
    btn.setAttribute("aria-label", title);
    const existingErr = btn.querySelector ? btn.querySelector(".st-err") : null;
    if (failed) {
      if (btn.classList) btn.classList.add("is-error");
      btn.setAttribute("data-thumb-failed", "1");
      if (!existingErr) {
        const badge = mark(doc.createElement("span"));
        badge.className = "st-err";
        badge.setAttribute("aria-hidden", "true");
        badge.textContent = "!";
        btn.append(badge);
      }
    } else {
      if (btn.classList) btn.classList.remove("is-error");
      if (typeof btn.removeAttribute === "function") btn.removeAttribute("data-thumb-failed");
      else btn.setAttribute("data-thumb-failed", "");
      if (existingErr) existingErr.remove();
    }
  }
  function syncVeil(btn, imgs, slotIdx) {
    const veil = imgs.length > 5 && slotIdx === 4;
    const existing = btn.querySelector ? btn.querySelector(".st-veil") : null;
    if (veil) {
      const text = "+" + (imgs.length - 4);
      if (existing) {
        if (existing.textContent !== text) existing.textContent = text;
      } else {
        const v = mark(doc.createElement("span"));
        v.className = "st-veil";
        v.textContent = text;
        btn.append(v);
      }
    } else if (existing) {
      existing.remove();
    }
    return veil;
  }
  function populateButtonThumb(btn, im, entry, slotIdx) {
    const imgs = entry.imgs;
    const item = imgs[slotIdx];
    if (!item) return;
    const veil = imgs.length > 5 && slotIdx === 4;
    const sid = loadingSession;
    const epoch = sessionEpoch;
    const immediate = item.dataUrl || (sid ? thumbDataUrls.get(cacheKey(sid, item.key)) : null);
    if (immediate) {
      if (im.src !== immediate) im.src = immediate;
      setButtonError(btn, item, slotIdx, imgs.length, veil, false);
      return;
    }
    void loadThumb(item, sid, epoch).then((url) => {
      if (disposed || epoch !== sessionEpoch) return;
      if (btn.getAttribute("data-item-key") !== item.key) return;
      im.src = url;
      const curImgs = entry.imgs || imgs;
      const curVeil = curImgs.length > 5 && slotIdx === 4;
      setButtonError(btn, item, slotIdx, curImgs.length, curVeil, false);
    }).catch((err) => {
      if (disposed || epoch !== sessionEpoch || err && err.code === "STALE_SESSION") return;
      if (btn.getAttribute("data-item-key") !== item.key) return;
      const curImgs = entry.imgs || imgs;
      const curVeil = curImgs.length > 5 && slotIdx === 4;
      setButtonError(btn, item, slotIdx, curImgs.length, curVeil, true);
    });
  }
  function makeThumbButton(entry, slotIdx) {
    const imgs = entry.imgs;
    const item = imgs[slotIdx];
    const btn = mark(doc.createElement("button"));
    btn.type = "button";
    btn.className = "st-thumb " + (imgs.length > 1 ? "st-item" : "st-single");
    btn.setAttribute("data-item-key", item.key);
    const im = mark(doc.createElement("img"));
    im.alt = item.label;
    btn.append(im);
    const veil = syncVeil(btn, imgs, slotIdx);
    setButtonError(btn, item, slotIdx, imgs.length, veil, false);
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      hideHover();
      const curImgs = entry.imgs;
      if (!curImgs || !curImgs.length) return;
      openLightbox(curImgs, Math.min(slotIdx, curImgs.length - 1));
    });
    btn.addEventListener("mouseenter", () => {
      const curImgs = entry.imgs;
      const curItem = curImgs && curImgs[slotIdx];
      if (!curItem) return;
      if (btn.getAttribute("data-thumb-failed") === "1") {
        populateButtonThumb(btn, im, entry, slotIdx);
      }
      scheduleHover(curItem, slotIdx, curImgs.length, btn);
    });
    btn.addEventListener("mouseleave", hideHover);
    populateButtonThumb(btn, im, entry, slotIdx);
    return btn;
  }
  function paintStripContent(entry) {
    const imgs = entry.imgs;
    const multi = imgs.length > 1;
    const slots = multi ? Math.min(imgs.length, 5) : 1;
    const prevBtns = entry.el.children ? Array.from(entry.el.children) : [];
    let sameShape = prevBtns.length === slots;
    if (sameShape) {
      for (let i = 0; i < slots; i++) {
        const btn = prevBtns[i];
        if (!btn.getAttribute || btn.getAttribute("data-item-key") !== imgs[i].key) {
          sameShape = false;
          break;
        }
      }
    }
    if (sameShape) {
      const sid = loadingSession;
      for (let i = 0; i < slots; i++) {
        const btn = prevBtns[i];
        const item = imgs[i];
        const veil = syncVeil(btn, imgs, i);
        const failed = btn.getAttribute("data-thumb-failed") === "1";
        const im = btn.querySelector ? btn.querySelector("img") : null;
        if (im) im.alt = item.label;
        const cached = item.dataUrl || (sid ? thumbDataUrls.get(cacheKey(sid, item.key)) : null);
        if (im && cached) {
          if (im.src !== cached) im.src = cached;
          setButtonError(btn, item, i, imgs.length, veil, false);
        } else {
          setButtonError(btn, item, i, imgs.length, veil, failed);
        }
      }
      return;
    }
    const nextBtns = [];
    for (let i = 0; i < slots; i++) {
      nextBtns.push(makeThumbButton(entry, i));
    }
    entry.el.replaceChildren(...nextBtns);
  }
  function rowNativeSuppressed(row, it) {
    if (!isNativeImageTool(it && it.name)) return false;
    if (isRowOpen(row) || row.querySelector(":scope > .tl-body.open")) {
      wasOpenRows.add(row);
      return true;
    }
    if (!wasOpenRows.has(row)) return false;
    if (rowBodyHeight(row) > 2) return true;
    wasOpenRows.delete(row);
    return false;
  }
  function stopBubble(ev) {
    ev.stopPropagation();
  }
  function reconcile(desired) {
    for (const [key, d] of desired) {
      if (d.mount.closest('button, [role="button"], a[href]')) desired.delete(key);
    }
    for (const [key, entry] of strips) {
      if (!desired.has(key)) {
        strips.delete(key);
        entry.el.remove();
        spare.delete(key);
        spare.set(key, entry);
      }
    }
    evictMap(spare, SPARE_LIMIT);
    for (const [key, d] of desired) {
      const sig = d.imgs.map((x) => `${x.key}:${x.label}`).join("|");
      let entry = strips.get(key);
      if (!entry) {
        entry = spare.get(key);
        if (entry) spare.delete(key);
      }
      if (!entry) {
        const el = mark(doc.createElement("div"));
        el.className = "ekd-side-strip";
        el.setAttribute("data-ekd-ctx-key", key);
        el.setAttribute("data-ekdp-chat-only", "1");
        for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "keydown", "keyup"]) {
          el.addEventListener(type, stopBubble);
        }
        entry = { el, sig: "", imgs: d.imgs };
      }
      entry.imgs = d.imgs;
      if (entry.el.parentElement !== d.mount) d.mount.append(entry.el);
      if (entry.sig !== sig) {
        entry.sig = sig;
        paintStripContent(entry);
      }
      strips.set(key, entry);
    }
    if (hoverAnchorBtn && !hoverAnchorBtn.isConnected) hideHover();
  }
  function clearSessionState(nextSid) {
    sessionEpoch++;
    loadingSession = nextSid;
    closeLightbox();
    hideHover();
    flushStaleQueue();
    for (const entry of strips.values()) entry.el.remove();
    strips.clear();
    spare.clear();
    itemMap.clear();
    itemTurnMap.clear();
    turnMap.clear();
    turnsByOrdinal.clear();
    turnSigMap.clear();
    turnBaseMap.clear();
    turnIndex.clear();
    domTurnCache.clear();
    latestPageTurnIds = /* @__PURE__ */ new Set();
    hasMore = false;
    nextBefore = null;
    nextBeforeKnown = false;
    initialPageLoaded = false;
    lastInitAttemptAt = 0;
    pageFailCount = 0;
    nextPageRetryAt = 0;
    latestFailCount = 0;
    nextLatestRetryAt = 0;
    lastMissingSig = "";
    loadingPage = false;
    fetchingLatest = false;
    lastLatestAt = 0;
    idleRefreshCount = 0;
  }
  function domTurnIdOf(el) {
    if (!el) return "";
    const direct = typeof el.getAttribute === "function" ? (el.getAttribute("data-turn-id") || "").trim() : "";
    if (direct) return direct;
    const ancestor = typeof el.closest === "function" ? el.closest("[data-turn-id]") : null;
    if (!ancestor) return "";
    return (ancestor.getAttribute("data-turn-id") || "").trim();
  }
  function resolveTurnByDomId(domTurnId) {
    if (!domTurnId) return null;
    const exact = turnMap.get(domTurnId);
    if (exact) return { turn: exact, direct: true };
    const byItem = itemTurnMap.get(domTurnId);
    if (byItem) return { turn: byItem, direct: true };
    const stripped = stripTurnSuffix(domTurnId);
    if (stripped) {
      const exactStripped = turnMap.get(stripped);
      if (exactStripped) return { turn: exactStripped, direct: true };
      const byBaseStripped = turnBaseMap.get(stripped);
      if (byBaseStripped && byBaseStripped !== AMBIGUOUS_TURN) {
        return { turn: byBaseStripped, direct: true };
      }
    }
    const byBase = turnBaseMap.get(domTurnId);
    if (byBase && byBase !== AMBIGUOUS_TURN) {
      return { turn: byBase, direct: true };
    }
    const cachedKapId = domTurnCache.get(domTurnId);
    if (cachedKapId) {
      const cached = turnMap.get(cachedKapId);
      if (cached) return { turn: cached, direct: false };
    }
    return null;
  }
  function resolveTurnByChildTools(bl) {
    for (const r of Array.from(bl.querySelectorAll(".tool-line"))) {
      const k = r.getAttribute("data-block-key") || r.getAttribute("data-scroll-anchor-id") || "";
      if (!k) continue;
      const it = itemMap.get(k) || itemMap.get(k.split("__")[0] || "");
      const t = it ? itemTurnMap.get(it.id) : null;
      if (t) return t;
    }
    return null;
  }
  function matchUnclaimedTurnByProbes(bl, claimedTurns) {
    const probes = [];
    for (const r of Array.from(bl.querySelectorAll("[data-history-key]"))) {
      const hk = r.getAttribute("data-history-key") || "";
      const m = /^(text|thinking|activity-run)-(\d+)$/.exec(hk);
      if (m) probes.push({ kind: m[1], idx: Number(m[2]) });
      if (probes.length >= 14) break;
    }
    if (!probes.length) return null;
    const minScore = probes.length >= 2 ? 2 : 1;
    let best = null;
    let bestScore = 0;
    let bestCount = 0;
    for (const [tid, t] of turnMap) {
      if (claimedTurns.has(tid)) continue;
      const map = turnIndex.get(tid);
      if (!map) continue;
      const base = turnAssistantOrigin(t);
      let score = 0;
      for (const p of probes) {
        const it = map.get(base + p.idx);
        if (!it) continue;
        const match = p.kind === "text" && it.type === "assistant_message" || p.kind === "thinking" && (it.type === "reasoning" || it.type === "thinking") || p.kind === "activity-run" && (it.type === "tool_call" || it.type === "reasoning" || it.type === "thinking");
        if (match) score++;
      }
      if (score < minScore) continue;
      if (score > bestScore) {
        bestScore = score;
        best = t;
        bestCount = 1;
      } else if (score === bestScore) {
        bestCount++;
      }
    }
    return bestCount === 1 ? best : null;
  }
  function resolveBlockTurns(blocks) {
    const resolved = /* @__PURE__ */ new Map();
    const claimedTurns = /* @__PURE__ */ new Set();
    const pending = [];
    let kapHasMsgIds = false;
    for (const tid of turnMap.keys()) {
      if (isMsgLikeId(tid)) {
        kapHasMsgIds = true;
        break;
      }
    }
    if (!kapHasMsgIds) {
      for (const iid of itemTurnMap.keys()) {
        if (isMsgLikeId(iid)) {
          kapHasMsgIds = true;
          break;
        }
      }
    }
    for (const bl of blocks) {
      const domTurnId = domTurnIdOf(bl);
      const byDom = resolveTurnByDomId(domTurnId);
      const byTool = byDom?.direct || domTurnId && hasMore ? null : resolveTurnByChildTools(bl);
      const turn = byTool || byDom?.turn;
      if (turn) {
        resolved.set(bl, turn);
        claimedTurns.add(turn.turnId);
        if (domTurnId && byTool) domTurnCache.set(domTurnId, byTool.turnId);
        continue;
      }
      pending.push({ bl, domTurnId });
    }
    for (const entry of pending) {
      const { bl, domTurnId } = entry;
      if (domTurnId) {
        if (hasMore || turnMap.size === 0) continue;
        if (!isMsgLikeId(domTurnId) || kapHasMsgIds) continue;
      }
      const guessed = matchUnclaimedTurnByProbes(bl, claimedTurns);
      if (guessed) {
        resolved.set(bl, guessed);
        claimedTurns.add(guessed.turnId);
      }
    }
    return resolved;
  }
  function nextNumericEnd(row) {
    for (let sib = row && row.nextElementSibling || null; sib; sib = sib.nextElementSibling) {
      const hk = sib.getAttribute("data-history-key") || "";
      if (hk) {
        const m = /-(\d+)$/.exec(hk);
        return m ? Number(m[1]) : null;
      }
      const bk = sib.getAttribute("data-block-key") || "";
      if (bk) {
        const m = /^(?:text|thinking|activity-run)-(\d+)$/.exec(bk);
        if (m) return Number(m[1]);
      }
    }
    return null;
  }
  function locateActivityTurn(turn, index, anchoredTurns) {
    while (index > (turn.items.at(-1)?.index ?? -1)) {
      if (turnsByOrdinal.get(turn.ordinal) !== turn || !turn.items.length) return null;
      const next = turnsByOrdinal.get(turn.ordinal + 1);
      if (!next || anchoredTurns.has(next.turnId) || !next._notificationTurn) return null;
      index -= turn.items.at(-1).index + 1;
      turn = next;
    }
    return { turn, index };
  }
  function recordPageFailure(err) {
    if (isPermissionDeniedError(err)) {
      capabilityDenied = true;
      return;
    }
    pageFailCount++;
    nextPageRetryAt = Date.now() + nextBackoffDelay(pageFailCount);
  }
  function recordLatestFailure(err) {
    if (isPermissionDeniedError(err)) {
      capabilityDenied = true;
      return;
    }
    latestFailCount++;
    nextLatestRetryAt = Date.now() + nextBackoffDelay(latestFailCount);
  }
  function sync() {
    if (disposed) return;
    const sid = String(getSessionId() || "").trim();
    const chat = sid ? Array.from(doc.querySelectorAll(".chat")).find((el) => !isElementInForeignHost(el)) : null;
    observeChat(chat || null);
    if (sid !== loadingSession) {
      clearSessionState(sid);
      if (sid && !capabilityDenied) {
        checkModal(true);
        const epoch = sessionEpoch;
        lastLatestAt = Date.now();
        lastInitAttemptAt = lastLatestAt;
        void runPageFetch(sid, 2, epoch);
      }
      return;
    }
    if (!sid) return;
    if (checkModal(true)) return;
    if (!chat) {
      reconcile(/* @__PURE__ */ new Map());
      return;
    }
    const nowTs = Date.now();
    if (!initialPageLoaded) {
      if (!capabilityDenied && !loadingPage && nowTs >= nextPageRetryAt && nowTs - lastInitAttemptAt >= INIT_RETRY_MS) {
        lastInitAttemptAt = nowTs;
        void runPageFetch(sid, 2, sessionEpoch);
      }
      return;
    }
    const desired = /* @__PURE__ */ new Map();
    let missingVisible = false;
    const missingParts = [];
    const closedGroups = /* @__PURE__ */ new Set();
    const allGroups = Array.from(chat.querySelectorAll(".activity-run")).filter((ar) => !isElementInForeignHost(ar));
    for (const ar of allGroups) {
      const head = ar.querySelector(".ar-head");
      if (head && !groupIsOpen(ar, head)) closedGroups.add(ar);
    }
    const allRows = Array.from(chat.querySelectorAll(".tool-line")).filter((row) => !isElementInForeignHost(row));
    for (const row of allRows) {
      const key = row.getAttribute("data-block-key") || row.getAttribute("data-scroll-anchor-id") || "";
      if (!key) continue;
      const it = itemMap.get(key) || itemMap.get(key.split("__")[0] || "");
      if (!it) {
        missingVisible = true;
        missingParts.push("r:" + key);
        continue;
      }
      const rawImgs = itemImages(it);
      if (!rawImgs.length) continue;
      const parentGroup = row.closest ? row.closest(".activity-run") : null;
      if (parentGroup && closedGroups.has(parentGroup)) continue;
      if (rowNativeSuppressed(row, it)) continue;
      const head = row.querySelector(":scope > .tl-head");
      if (!head) continue;
      const mount = head.matches('button, [role="button"], a[href]') ? row : head;
      desired.set("row:" + key, { mount, imgs: rawImgs });
    }
    const blockSet = /* @__PURE__ */ new Set();
    for (const ar of allGroups) {
      const bl = ar.closest ? ar.closest(".block-list") : null;
      if (bl) blockSet.add(bl);
    }
    const blockTurns = blockSet.size > 0 ? resolveBlockTurns(Array.from(blockSet)) : /* @__PURE__ */ new Map();
    const pendingGroups = [];
    const turnOriginSets = /* @__PURE__ */ new Map();
    const recordTurnOrigin = (turnId, originIdx) => {
      let set = turnOriginSets.get(turnId);
      if (!set) {
        set = /* @__PURE__ */ new Set();
        turnOriginSets.set(turnId, set);
      }
      set.add(originIdx);
    };
    for (const ar of allGroups) {
      const parent = ar.parentElement;
      const parentHk = parent && typeof parent.getAttribute === "function" ? parent.getAttribute("data-history-key") || "" : "";
      const hk = parentHk || ar.getAttribute("data-block-key") || "";
      const m = /activity-run-(\d+)$/.exec(hk);
      const head = ar.querySelector(".ar-head");
      if (!m || !head) continue;
      if (groupIsOpen(ar, head)) continue;
      const start = Number(m[1]);
      const bl = ar.closest ? ar.closest(".block-list") : null;
      let turn = bl ? blockTurns.get(bl) || null : null;
      if (!turn) {
        const directDomId = domTurnIdOf(ar);
        if (directDomId) {
          const byDom = resolveTurnByDomId(directDomId);
          if (byDom) turn = byDom.turn;
        }
      }
      if (!turn) {
        missingVisible = true;
        missingParts.push("g:" + (domTurnIdOf(bl || ar) || hk));
        continue;
      }
      const rowNode = parentHk ? parent : ar;
      const end = nextNumericEnd(rowNode);
      const anchorId = domTurnIdOf(bl || ar);
      const anchorItem = anchorId && itemTurnMap.get(anchorId) === turn ? itemMap.get(anchorId) : null;
      const userAnchor = anchorItem?.type === "user_message";
      const firstKey = userAnchor && bl ? bl.querySelector("[data-history-key]")?.getAttribute("data-history-key") : "";
      const zeroBasedReply = userAnchor && /^(?:activity-run|thinking|text)-0$/.test(firstKey || hk);
      const origin = !zeroBasedReply && typeof anchorItem?.index === "number" ? anchorItem.index : turnAssistantOrigin(turn);
      recordTurnOrigin(turn.turnId, origin);
      const anchored = Boolean(anchorItem || turnMap.get(anchorId) === turn);
      pendingGroups.push({ head, hk, start, end, turn, origin, anchored });
    }
    const anchoredTurns = new Set(turnOriginSets.keys());
    if (pendingGroups.length > 0) {
      for (const el of Array.from(chat.querySelectorAll("[data-turn-id]"))) {
        if (isElementInForeignHost(el)) continue;
        const domId = (el.getAttribute("data-turn-id") || "").trim();
        if (!domId) continue;
        const mappedTurn = itemTurnMap.get(domId) || turnMap.get(domId);
        if (!mappedTurn) continue;
        anchoredTurns.add(mappedTurn.turnId);
        if (!turnOriginSets.has(mappedTurn.turnId)) continue;
        const mappedItem = itemMap.get(domId);
        if (mappedItem && mappedItem.type !== "user_message" && typeof mappedItem.index === "number") {
          recordTurnOrigin(mappedTurn.turnId, mappedItem.index);
        }
      }
    }
    const sortedTurnOrigins = /* @__PURE__ */ new Map();
    for (const [tid, set] of turnOriginSets) {
      sortedTurnOrigins.set(tid, Array.from(set).sort((a, b) => a - b));
    }
    for (const grp of pendingGroups) {
      const { head, hk, start, end, turn, origin } = grp;
      const origins = sortedTurnOrigins.get(turn.turnId) || [origin];
      let nextOrigin = null;
      for (const o of origins) {
        if (o > origin) {
          nextOrigin = o;
          break;
        }
      }
      const first = origin + start;
      if (nextOrigin !== null && first >= nextOrigin) continue;
      const range = grp.anchored && nextOrigin === null ? locateActivityTurn(turn, first, anchoredTurns) : { turn, index: first };
      if (!range) continue;
      const limit = Math.min(nextOrigin ?? Infinity, end === null ? Infinity : range.index + (end - start));
      const out = [];
      const seen = /* @__PURE__ */ new Set();
      for (const it of range.turn.items) {
        if (it.index < range.index) continue;
        if (it.index >= limit || it.type === "assistant_message" || it.type === "notification" || it.type === "user_message") break;
        if (it.type !== "tool_call") continue;
        for (const img of itemImages(it)) {
          if (seen.has(img.key)) continue;
          seen.add(img.key);
          out.push(img);
        }
      }
      if (out.length) {
        const key = origins.length > 1 && origin !== origins[0] ? `ar:${turn.turnId}@${origin}:${hk}` : `ar:${turn.turnId}:${hk}`;
        const mount = head.closest(".ar-top") || head.parentElement;
        if (mount) desired.set(key, { mount, imgs: out });
      }
    }
    reconcile(desired);
    const missingSig = missingParts.length ? missingParts.join("|") : "";
    const hasNewMissing = Boolean(missingSig && missingSig !== lastMissingSig);
    if (!missingSig) lastMissingSig = "";
    if (hasNewMissing) idleRefreshCount = 0;
    if (!capabilityDenied && missingVisible && hasMore && !loadingPage && nowTs >= nextPageRetryAt) {
      void runPageFetch(sid, 1, sessionEpoch);
    }
    const refreshInterval = hasNewMissing ? LIVE_REFRESH_MIN_MS : idleRefreshCount >= 2 ? REFRESH_IDLE_MS : REFRESH_MIN_MS;
    if (!capabilityDenied && !isDocHidden() && initialPageLoaded && !fetchingLatest && !loadingPage && nowTs >= nextLatestRetryAt && nowTs - lastLatestAt >= refreshInterval) {
      fetchingLatest = true;
      lastLatestAt = nowTs;
      if (missingSig) lastMissingSig = missingSig;
      const epoch = sessionEpoch;
      refreshLatest(sid, epoch).finally(() => {
        if (epoch === sessionEpoch) fetchingLatest = false;
      });
    }
  }
  function rebuildIndexes() {
    turnBaseMap.clear();
    turnsByOrdinal.clear();
    turnIndex.clear();
    itemMap.clear();
    itemTurnMap.clear();
    for (const [tid, t] of turnMap) {
      if (Number.isSafeInteger(t.ordinal)) {
        turnsByOrdinal.set(t.ordinal, turnsByOrdinal.has(t.ordinal) ? null : t);
      }
      const baseTurnId = stripTurnSuffix(tid) || tid;
      const existingBase = turnBaseMap.get(baseTurnId);
      if (!existingBase) {
        turnBaseMap.set(baseTurnId, t);
      } else if (existingBase !== AMBIGUOUS_TURN && existingBase.turnId !== tid) {
        turnBaseMap.set(baseTurnId, AMBIGUOUS_TURN);
      }
      const imap = /* @__PURE__ */ new Map();
      for (const it of t.items || []) {
        imap.set(it.index, it);
        if (!it.id) continue;
        itemMap.set(it.id, it);
        itemTurnMap.set(it.id, t);
      }
      turnIndex.set(tid, imap);
    }
    for (const t of turnMap.values()) {
      for (const it of t.items || []) {
        if (!it.id) continue;
        const base = it.id.split("__")[0] || it.id;
        if (base !== it.id && !itemMap.has(base)) {
          itemMap.set(base, it);
          itemTurnMap.set(base, t);
        }
      }
    }
    for (const [domId, kapId] of domTurnCache) {
      if (!turnMap.has(kapId)) domTurnCache.delete(domId);
    }
  }
  function ingestPage(rawTurns, { isLatest, pageHasMore }) {
    const list = Array.isArray(rawTurns) ? rawTurns : [];
    let changed = false;
    const nextLatestIds = isLatest ? /* @__PURE__ */ new Set() : null;
    let minLatestOrdinal = null;
    for (const rawTurn of list) {
      if (!rawTurn || !rawTurn.turnId) continue;
      const previous = turnIndex.get(rawTurn.turnId);
      const normItems = Array.isArray(rawTurn.items) ? rawTurn.items.map((it) => ({
        ...it,
        _imgs: itemImages(it, previous?.get(it.index))
      })) : [];
      const turn = {
        ...rawTurn,
        items: normItems,
        _notificationTurn: normItems[0]?.type === "notification" && !normItems.some((it) => it.type === "user_message")
      };
      const sig = turnContentSignature(turn);
      turn._sig = sig;
      if (isLatest) {
        nextLatestIds.add(turn.turnId);
        if (typeof turn.ordinal === "number" && (minLatestOrdinal === null || turn.ordinal < minLatestOrdinal)) {
          minLatestOrdinal = turn.ordinal;
        }
      }
      const prevSig = turnSigMap.get(turn.turnId);
      if (prevSig !== sig) {
        turnMap.set(turn.turnId, turn);
        turnSigMap.set(turn.turnId, sig);
        changed = true;
      }
    }
    if (isLatest) {
      for (const [tid, existing] of Array.from(turnMap.entries())) {
        if (nextLatestIds.has(tid)) continue;
        if (pageHasMore) {
          if (typeof existing.ordinal === "number" && minLatestOrdinal !== null) {
            if (existing.ordinal < minLatestOrdinal) continue;
          } else if (!latestPageTurnIds.has(tid)) {
            continue;
          }
        }
        turnMap.delete(tid);
        turnSigMap.delete(tid);
        changed = true;
      }
      latestPageTurnIds = nextLatestIds;
    }
    if (changed) rebuildIndexes();
    return changed;
  }
  async function runPageFetch(sid, maxPages, epoch) {
    if (loadingPage || !sid || sid !== loadingSession || epoch !== sessionEpoch || disposed) return;
    loadingPage = true;
    let fetchedAny = false;
    try {
      for (let page = 0; page < maxPages && sid === loadingSession && epoch === sessionEpoch && !disposed; page++) {
        const isFirstPage = !nextBeforeKnown;
        const prevBefore = nextBefore;
        if (!isFirstPage && !nextBefore) {
          hasMore = false;
          break;
        }
        const payload = isFirstPage ? { id: sid, size: 50 } : { id: sid, size: 50, before: nextBefore };
        try {
          const res = await callAction("sessions.contextMedia", payload);
          if (sid !== loadingSession || epoch !== sessionEpoch || disposed) return;
          if (!res) {
            recordPageFailure(null);
            break;
          }
          const nextMore = Boolean(res.hasMore);
          const rawNextBefore = res.nextBefore ?? null;
          ingestPage(res.turns || [], { isLatest: isFirstPage, pageHasMore: nextMore });
          fetchedAny = true;
          pageFailCount = 0;
          nextPageRetryAt = 0;
          if (isFirstPage) {
            initialPageLoaded = true;
            idleRefreshCount = 0;
            lastLatestAt = Date.now();
          }
          if (!isFirstPage && nextMore && (rawNextBefore === null || rawNextBefore === prevBefore)) {
            hasMore = false;
          } else {
            hasMore = nextMore;
          }
          nextBefore = rawNextBefore;
          nextBeforeKnown = true;
          if (!hasMore) break;
        } catch (err) {
          if (epoch === sessionEpoch && sid === loadingSession && !disposed) {
            recordPageFailure(err);
          }
          break;
        }
      }
    } finally {
      if (epoch === sessionEpoch) loadingPage = false;
    }
    if (fetchedAny && !disposed && epoch === sessionEpoch) {
      sync();
    }
  }
  async function refreshLatest(sid, epoch) {
    try {
      const res = await callAction("sessions.contextMedia", { id: sid, size: 50 });
      if (sid !== loadingSession || epoch !== sessionEpoch || disposed) return;
      if (!res) {
        recordLatestFailure(null);
        return;
      }
      latestFailCount = 0;
      nextLatestRetryAt = 0;
      const changed = ingestPage(res.turns || [], { isLatest: true, pageHasMore: Boolean(res.hasMore) });
      if (!changed) {
        idleRefreshCount++;
        return;
      }
      idleRefreshCount = 0;
      sync();
    } catch (err) {
      if (epoch === sessionEpoch && sid === loadingSession && !disposed) {
        recordLatestFailure(err);
      }
    }
  }
  function scheduleSync() {
    if (syncFrame !== null || disposed || isDocHidden()) return;
    syncFrame = win.requestAnimationFrame(() => {
      syncFrame = null;
      if (!disposed && !isDocHidden()) sync();
    });
  }
  function onDocClick(ev) {
    const target = ev && ev.target;
    if (target?.closest?.(".ekd-side-strip, .ekd-ctx-float-root")) return;
    scheduleModalCheck(60);
    if (!target || typeof target.closest !== "function") return;
    if (target.closest(".tool-line, .activity-run, .tl-head, .ar-head")) {
      idleRefreshCount = 0;
      scheduleSync();
    }
  }
  function onKeyModal() {
    scheduleModalCheck(90);
  }
  function onTransitionEvent(ev) {
    const target = ev && ev.target;
    if (!target || typeof target.closest !== "function") return;
    if (target.closest('.settings-dialog, .ui-dialog__overlay, .wizard, dialog, [role="dialog"], [role="alertdialog"]')) {
      if (!target.closest(".ekd-ctx-float-root")) scheduleModalCheck(50);
      return;
    }
    if (target.matches(".tl-body, .ar-body") || target.parentElement?.matches(".tl-body, .ar-body")) scheduleSync();
  }
  function onActiveSession() {
    if (disposed) return;
    idleRefreshCount = 0;
    sync();
  }
  function onVisibilityChange() {
    if (disposed || isDocHidden()) return;
    idleRefreshCount = 0;
    sync();
  }
  function positionHover(btn) {
    if (!hoverEl || !btn || btn.isConnected === false || hoverEl.style.display === "none") return;
    const vw = win.innerWidth || 1200;
    const vh = win.innerHeight || 800;
    const b = btn.getBoundingClientRect();
    hoverEl.style.left = Math.max(12, Math.min(vw - 268, b.right - 256)) + "px";
    const h = hoverEl.offsetHeight || 175;
    let top = b.top - h - 8;
    if (top < 10) top = b.bottom + 8;
    if (top + h > vh - 10) top = Math.max(10, vh - h - 10);
    hoverEl.style.top = Math.round(top) + "px";
  }
  function scheduleHover(item, idx, total, btn) {
    hideHover();
    const sid = loadingSession;
    const epoch = sessionEpoch;
    win.addEventListener("scroll", hideHover, { capture: true, passive: true });
    hoverTimer = setTimeout(() => {
      hoverTimer = null;
      if (disposed || epoch !== sessionEpoch || !btn.isConnected || modalOpen) return hideHover();
      ensureFloatLayer();
      if (!hoverEl) {
        hoverEl = mark(doc.createElement("div"));
        hoverEl.className = "ekd-hover-card";
        hoverImg = mark(doc.createElement("img"));
        hoverImg.alt = "";
        hoverImg.style.display = "none";
        hoverImg.addEventListener("load", () => {
          if (!disposed && hoverAnchorBtn) positionHover(hoverAnchorBtn);
        });
        const cap = mark(doc.createElement("div"));
        cap.className = "cap";
        const capName = mark(doc.createElement("span"));
        capName.className = "cap-name";
        const capPos = mark(doc.createElement("span"));
        capPos.className = "cap-pos";
        cap.append(capName, capPos);
        hoverEl.append(hoverImg, cap);
        floatLayer.append(hoverEl);
      }
      hoverAnchorBtn = btn;
      const posText = `${idx + 1} / ${total}`;
      const keyNow = `${sid}\0${item.key}\0${posText}`;
      if (lastHoverKey !== keyNow) {
        lastHoverKey = keyNow;
        const n = hoverEl.querySelector(".cap-name");
        const p = hoverEl.querySelector(".cap-pos");
        if (n) n.textContent = item.label;
        if (p) p.textContent = posText;
        const showImg = hoverImg;
        if (showImg) {
          const cached = item.dataUrl || (sid ? thumbDataUrls.get(cacheKey(sid, item.key)) : null);
          if (cached) {
            showImg.src = cached;
            showImg.style.display = "block";
          } else {
            showImg.style.display = "none";
            void loadThumb(item, sid, epoch).then((url) => {
              if (!disposed && epoch === sessionEpoch && hoverEl && lastHoverKey === keyNow && hoverImg === showImg) {
                showImg.src = url;
                showImg.style.display = "block";
                if (hoverAnchorBtn) positionHover(hoverAnchorBtn);
              }
            }).catch(() => {
            });
          }
        }
      }
      if (modalOpen) return;
      hoverEl.style.display = "block";
      positionHover(btn);
    }, 220);
  }
  function hideHover() {
    win.removeEventListener("scroll", hideHover, true);
    if (hoverTimer) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    hoverAnchorBtn = null;
    if (hoverEl) hoverEl.style.display = "none";
  }
  function openLightbox(items, index) {
    closeLightbox();
    if (!items || !items.length) return;
    ensureFloatLayer();
    lbItems = items.slice();
    lbIdx = Math.max(0, Math.min(index, lbItems.length - 1));
    lbPrevFocus = doc.activeElement || null;
    lbEl = mark(doc.createElement("div"));
    lbEl.className = "ekd-img-lb";
    lbEl.tabIndex = -1;
    lbEl.setAttribute("role", "dialog");
    lbEl.setAttribute("aria-modal", "true");
    lbEl.setAttribute("aria-label", "图片预览");
    const mkLbBtn = (cls, act, text, ariaLabel) => {
      const b = mark(doc.createElement("button"));
      b.type = "button";
      b.className = cls;
      b.setAttribute("data-act", act);
      b.textContent = text;
      if (ariaLabel) b.setAttribute("aria-label", ariaLabel);
      return b;
    };
    const bar = mark(doc.createElement("div"));
    bar.className = "lb-bar";
    const posEl = mark(doc.createElement("span"));
    posEl.className = "lb-pos";
    bar.append(
      mkLbBtn("lb-btn", "copy", "复制图片"),
      mkLbBtn("lb-btn", "save", "保存到本地"),
      posEl
    );
    const closeBtn = mkLbBtn("lb-btn lb-close", "close", "关闭 Esc");
    const prevBtn = mkLbBtn("lb-btn lb-arrow lb-prev", "prev", "‹", "上一张");
    const stage = mark(doc.createElement("div"));
    stage.className = "lb-stage";
    const lbImg = mark(doc.createElement("img"));
    lbImg.className = "lb-img";
    lbImg.alt = "";
    lbImg.style.display = "none";
    const lbStatus = mark(doc.createElement("div"));
    lbStatus.className = "lb-status";
    lbStatus.style.display = "none";
    stage.append(lbImg, lbStatus);
    const nextBtn = mkLbBtn("lb-btn lb-arrow lb-next", "next", "›", "下一张");
    const hintEl = mark(doc.createElement("div"));
    hintEl.className = "lb-hint";
    hintEl.textContent = "← → 切换图片 · Esc 关闭";
    const capEl = mark(doc.createElement("div"));
    capEl.className = "lb-cap";
    lbEl.append(bar, closeBtn, prevBtn, stage, nextBtn, hintEl, capEl);
    lbEl.addEventListener("click", (ev) => {
      if (ev.target === lbEl) {
        closeLightbox();
        return;
      }
      const target = ev.target && ev.target.closest ? ev.target.closest("[data-act]") : null;
      const act = target && target.getAttribute && target.getAttribute("data-act") || (target && target.dataset ? target.dataset.act : null);
      if (act === "close") closeLightbox();
      else if (act === "prev") step(-1);
      else if (act === "next") step(1);
      else if (act === "copy" && target) void copyCur(target);
      else if (act === "save") saveCur();
    });
    floatLayer.append(lbEl);
    win.addEventListener("keydown", onKey, true);
    if (typeof closeBtn.focus === "function") closeBtn.focus();
    else if (typeof lbEl.focus === "function") lbEl.focus();
    void updateLb();
  }
  function closeLightbox() {
    lbSeq++;
    win.removeEventListener("keydown", onKey, true);
    if (lbEl) {
      lbEl.remove();
      lbEl = null;
    }
    lbItems = [];
    lbIdx = 0;
    if (lbEphemeralUrl) {
      URL.revokeObjectURL(lbEphemeralUrl);
      lbEphemeralUrl = "";
    }
    activeLbCacheKey = "";
    lbLoaded = null;
    evictFullCache("");
    const prev = lbPrevFocus;
    lbPrevFocus = null;
    if (prev && prev.isConnected !== false && typeof prev.focus === "function") {
      try {
        prev.focus();
      } catch {
      }
    }
  }
  function step(d) {
    if (!lbItems.length) return;
    lbIdx = (lbIdx + d + lbItems.length) % lbItems.length;
    void updateLb();
  }
  async function updateLb() {
    const box = lbEl;
    if (!box || !lbItems[lbIdx]) return;
    const seq = ++lbSeq;
    const sid = loadingSession;
    const epoch = sessionEpoch;
    const item = lbItems[lbIdx];
    const cKey = cacheKey(sid, item.key);
    if (lbEphemeralUrl) {
      URL.revokeObjectURL(lbEphemeralUrl);
      lbEphemeralUrl = "";
    }
    activeLbCacheKey = cKey;
    lbLoaded = null;
    evictFullCache(cKey);
    const pos = box.querySelector(".lb-pos");
    const cap = box.querySelector(".lb-cap");
    const img = box.querySelector(".lb-img");
    const status = box.querySelector(".lb-status");
    if (pos) pos.textContent = `第 ${lbIdx + 1} / ${lbItems.length} 张`;
    if (cap) cap.textContent = item.label;
    if (img) {
      img.style.display = "none";
      img.src = "";
    }
    if (status) {
      status.textContent = "加载原图中…";
      status.style.display = "block";
    }
    const stillCurrent = () => !disposed && lbEl === box && box.isConnected && lbSeq === seq && epoch === sessionEpoch;
    try {
      const loaded = await loadFull(item, sid, epoch, stillCurrent);
      if (!stillCurrent()) {
        if (loaded && loaded.ephemeral && loaded.url) URL.revokeObjectURL(loaded.url);
        return;
      }
      if (loaded.ephemeral) {
        lbEphemeralUrl = loaded.url;
        activeLbCacheKey = "";
      } else {
        activeLbCacheKey = cKey;
      }
      lbLoaded = { key: cKey, url: loaded.url, mimeType: loaded.mimeType, ephemeral: Boolean(loaded.ephemeral) };
      if (img) {
        img.src = loaded.url;
        img.style.display = "block";
      }
      if (status) status.style.display = "none";
    } catch {
      if (!stillCurrent()) return;
      if (status) {
        status.textContent = "图片加载失败";
        status.style.display = "block";
      }
    }
  }
  async function copyCur(btn) {
    const item = lbItems[lbIdx];
    if (!item) return;
    const sid = loadingSession;
    const epoch = sessionEpoch;
    const cKey = cacheKey(sid, item.key);
    let ownedEphemeralUrl = "";
    try {
      const loaded = lbLoaded && lbLoaded.key === cKey ? lbLoaded : await loadFull(item, sid, epoch);
      if (loaded !== lbLoaded && loaded.ephemeral && loaded.url) ownedEphemeralUrl = loaded.url;
      if (disposed || epoch !== sessionEpoch) return;
      const blob = await (await fetch(loaded.url)).blob();
      const pngBlob = blob.type === "image/png" ? blob : await new Promise((resolve) => {
        createImageBitmap(blob).then((bmp) => {
          try {
            const c = doc.createElement("canvas");
            c.width = bmp.width;
            c.height = bmp.height;
            const ctx2d = c.getContext("2d");
            if (ctx2d) ctx2d.drawImage(bmp, 0, 0);
            c.toBlob((b) => resolve(b), "image/png");
          } finally {
            if (typeof bmp.close === "function") bmp.close();
          }
        }).catch(() => resolve(null));
      });
      if (!pngBlob) throw new Error("png-convert-failed");
      if (!navigator || !navigator.clipboard || typeof navigator.clipboard.write !== "function" || typeof ClipboardItem !== "function") {
        throw new Error("clipboard-unavailable");
      }
      await navigator.clipboard.write([new ClipboardItem({ "image/png": pngBlob })]);
      if (disposed || !btn.isConnected) return;
      btn.textContent = "已复制";
      setTimeout(() => {
        if (!disposed && btn.isConnected) btn.textContent = "复制图片";
      }, 1200);
    } catch {
      if (disposed || !btn.isConnected) return;
      btn.textContent = "复制失败";
      setTimeout(() => {
        if (!disposed && btn.isConnected) btn.textContent = "复制图片";
      }, 1200);
    } finally {
      if (ownedEphemeralUrl) URL.revokeObjectURL(ownedEphemeralUrl);
    }
  }
  function saveCur() {
    const item = lbItems[lbIdx];
    if (!item) return;
    const sid = loadingSession;
    const epoch = sessionEpoch;
    const cKey = cacheKey(sid, item.key);
    const loadPromise = lbLoaded && lbLoaded.key === cKey ? Promise.resolve(lbLoaded) : loadFull(item, sid, epoch);
    void loadPromise.then((loaded) => {
      const ownedEphemeral = loaded !== lbLoaded && loaded.ephemeral && loaded.url ? loaded.url : "";
      if (disposed || epoch !== sessionEpoch) {
        if (ownedEphemeral) URL.revokeObjectURL(ownedEphemeral);
        return;
      }
      const a = mark(doc.createElement("a"));
      a.href = loaded.url;
      a.download = sanitizeDownloadName(item.label, loaded.mimeType);
      doc.body.append(a);
      a.click();
      a.remove();
      if (ownedEphemeral) setTimeout(() => URL.revokeObjectURL(ownedEphemeral), 1e3);
    }).catch(() => {
    });
  }
  function onKey(ev) {
    if (!lbEl) return;
    if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      closeLightbox();
      return;
    }
    if (ev.key === "ArrowLeft") {
      ev.preventDefault();
      ev.stopPropagation();
      step(-1);
      return;
    }
    if (ev.key === "ArrowRight") {
      ev.preventDefault();
      ev.stopPropagation();
      step(1);
      return;
    }
    if (ev.key === "Tab") {
      const buttons = Array.from(lbEl.querySelectorAll("button"));
      if (!buttons.length) return;
      const curIdx = buttons.indexOf(doc.activeElement);
      const nextIdx = ev.shiftKey ? curIdx <= 0 ? buttons.length - 1 : curIdx - 1 : curIdx < 0 || curIdx >= buttons.length - 1 ? 0 : curIdx + 1;
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof buttons[nextIdx].focus === "function") buttons[nextIdx].focus();
    }
  }
  function attachObservers() {
    const sharedBus = opts.domObserver || getSharedDomObserver();
    if (sharedBus && typeof sharedBus.observe === "function") {
      try {
        const stopBody = sharedBus.observe({ target: doc.body, childList: true }, () => scheduleModalCheck(40));
        if (typeof stopBody === "function") observerDisposers.push(stopBody);
      } catch {
      }
      if (doc.documentElement) {
        try {
          const stopAttr = sharedBus.observe({
            target: doc.documentElement,
            attributes: true,
            attributeFilter: ["data-ekdp-dialog-open", "data-ekdp-main-page"]
          }, () => checkModal(false));
          if (typeof stopAttr === "function") observerDisposers.push(stopAttr);
        } catch {
        }
      }
      if (observerDisposers.length > 0) return;
    }
    const MO = win && win.MutationObserver || (typeof MutationObserver !== "undefined" ? MutationObserver : null);
    if (MO) {
      const bodyObserver = new MO((records) => {
        if (Array.isArray(records) && records.length > 0) {
          const allSelf = records.every((rec) => {
            const added = rec && rec.addedNodes ? Array.from(rec.addedNodes) : [];
            const removed = rec && rec.removedNodes ? Array.from(rec.removedNodes) : [];
            if (!added.length && !removed.length) return false;
            return added.every(hasManagedNode) && removed.every(hasManagedNode);
          });
          if (allSelf) return;
        }
        scheduleModalCheck(60);
      });
      bodyObserver.observe(doc.body, { childList: true });
      observerDisposers.push(() => {
        try {
          bodyObserver.disconnect();
        } catch {
        }
      });
    }
  }
  return {
    start() {
      if (started || disposed) return;
      started = true;
      ensureFloatLayer();
      pollTimer = setInterval(() => {
        if (!isDocHidden()) sync();
      }, pollMs);
      if (pollTimer && typeof pollTimer.unref === "function") pollTimer.unref();
      win.addEventListener("keydown", onKeyModal, true);
      win.addEventListener("ekd:active-session", onActiveSession);
      attachObservers();
      if (doc.addEventListener) {
        doc.addEventListener("visibilitychange", onVisibilityChange);
        doc.addEventListener("click", onDocClick, true);
        doc.addEventListener("transitionend", onTransitionEvent, true);
        doc.addEventListener("animationend", onTransitionEvent, true);
      }
      sync();
    },
    sync,
    dispose() {
      if (disposed) return;
      disposed = true;
      sessionEpoch++;
      flushStaleQueue();
      if (pollTimer !== null) clearInterval(pollTimer);
      if (syncFrame !== null) win.cancelAnimationFrame(syncFrame);
      observeChat(null);
      win.removeEventListener("keydown", onKeyModal, true);
      win.removeEventListener("ekd:active-session", onActiveSession);
      if (modalTimer !== null) clearTimeout(modalTimer);
      while (observerDisposers.length > 0) {
        const stop = observerDisposers.pop();
        try {
          stop();
        } catch {
        }
      }
      if (doc.removeEventListener) {
        doc.removeEventListener("visibilitychange", onVisibilityChange);
        doc.removeEventListener("click", onDocClick, true);
        doc.removeEventListener("transitionend", onTransitionEvent, true);
        doc.removeEventListener("animationend", onTransitionEvent, true);
      }
      closeLightbox();
      hideHover();
      for (const entry of strips.values()) entry.el.remove();
      strips.clear();
      spare.clear();
      for (const cached of fullCache.values()) {
        if (cached && cached.url) URL.revokeObjectURL(cached.url);
      }
      fullCache.clear();
      fullCacheBytes = 0;
      thumbDataUrls.clear();
      inflight.clear();
      itemMap.clear();
      itemTurnMap.clear();
      turnMap.clear();
      turnsByOrdinal.clear();
      turnSigMap.clear();
      turnBaseMap.clear();
      turnIndex.clear();
      domTurnCache.clear();
      latestPageTurnIds = /* @__PURE__ */ new Set();
      if (floatLayer) {
        floatLayer.remove();
        floatLayer = null;
      }
    },
    stats() {
      return {
        strips: strips.size,
        spare: spare.size,
        modalOpen,
        sessionId: loadingSession,
        items: itemMap.size,
        turns: turnMap.size
      };
    }
  };
}

// plugins/context-images-src/src/entry/renderer.js
function activate(ctx) {
  const doc = typeof document !== "undefined" ? document : null;
  if (!doc || !doc.body) return () => {
  };
  const win = typeof window !== "undefined" ? window : void 0;
  const style = doc.createElement("style");
  style.setAttribute("data-ekd-context-images-style", "1");
  style.setAttribute("data-ekdp-managed", "true");
  style.setAttribute("data-ekdp-plugin", "kimicode-plus.context-images");
  style.textContent = context_images_default;
  (doc.head || doc.body).append(style);
  const hasHostSession = typeof ctx?.activeSessionId === "function";
  const controller = createContextImages({
    doc,
    win,
    getSessionId: hasHostSession ? () => String(ctx.activeSessionId() || "").trim() : void 0,
    callAction: (action, payload) => ctx.core.request(action, payload)
  });
  controller.start();
  return () => {
    controller.dispose();
    style.remove();
  };
}
export {
  activate,
  createContextImages
};

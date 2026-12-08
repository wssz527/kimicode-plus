import {
  IMAGE_EXT_TO_MIME,
  MAX_THUMB_CONCURRENCY,
  MAX_THUMB_TOTAL_PIXELS,
  THUMB_CACHE_LIMIT,
  THUMB_MAX_SIZE,
  base64ToBytes,
  fileExtension,
  firstNonEmptyString,
} from "../model/constants.js";
import { createDecodeBudgetTracker, releaseCanvasElement } from "./decode.js";

export function createThumbnailService({
  ctx,
  isDisposed,
  budgetTracker = createDecodeBudgetTracker(),
  cacheLimit = THUMB_CACHE_LIMIT,
  maxThumbSize = THUMB_MAX_SIZE,
  maxThumbTotalPixels = MAX_THUMB_TOTAL_PIXELS,
  maxConcurrency = MAX_THUMB_CONCURRENCY,
  onQueueIdleNotify,
} = {}) {
  const thumbnailCache = new Map();
  const thumbnailLoads = new Set();
  const thumbnailFailures = new Map();
  const thumbnailQueue = [];
  const thumbnailQueuedSet = new Set();
  const thumbnailEvictedIds = new Set();
  const liveObjectUrls = new Set();
  let thumbnailActiveCount = 0;

  function totalThumbPixels() {
    let total = 0;
    for (const entry of thumbnailCache.values()) {
      total += Number(entry?.pixels) || 0;
    }
    return total;
  }

  function releaseThumbnail(blobId) {
    const entry = thumbnailCache.get(blobId);
    if (!entry) return;
    thumbnailCache.delete(blobId);
    releaseCanvasElement(entry.canvas);
    entry.canvas = null;
    entry.pixels = 0;
  }

  function rememberThumbnail(blobId, canvas, width, height, origWidth = 0, origHeight = 0) {
    releaseThumbnail(blobId);
    thumbnailEvictedIds.delete(blobId);
    const pixels = Math.max(1, width) * Math.max(1, height);
    thumbnailCache.set(blobId, { canvas, width, height, origWidth, origHeight, pixels });
    while (
      thumbnailCache.size > cacheLimit
      || (thumbnailCache.size > 1 && totalThumbPixels() > maxThumbTotalPixels)
    ) {
      const oldestKey = thumbnailCache.keys().next().value;
      releaseThumbnail(oldestKey);
      if (oldestKey) {
        thumbnailEvictedIds.add(oldestKey);
      }
    }
  }

  async function decodeDownsampledThumbnail(blobId) {
    const cached = thumbnailCache.get(blobId);
    if (cached && cached.canvas) return cached;
    if (!ctx?.storage?.blobs?.get || isDisposed?.()) return null;

    const entry = await budgetTracker.run(async () => {
      if (isDisposed?.()) return null;
      const data = await ctx.storage.blobs.get(blobId);
      if (isDisposed?.()) return null;
      const bytes = base64ToBytes(data.dataBase64);
      const mimeType = firstNonEmptyString(data.contentType, IMAGE_EXT_TO_MIME[fileExtension(data.name)], "image/png");
      const blob = new Blob([bytes], { type: mimeType });
      const targetDoc = typeof document !== "undefined" ? document : null;
      if (!targetDoc) return null;

      if (typeof globalThis.createImageBitmap === "function") {
        let bitmap = null;
        try {
          bitmap = await globalThis.createImageBitmap(blob);
          if (isDisposed?.()) return null;
          const w = Math.max(1, bitmap.width || 1);
          const h = Math.max(1, bitmap.height || 1);
          const check = budgetTracker.validateDimensions(w, h);
          if (!check.ok) return null;
          const scale = Math.min(1, maxThumbSize / Math.max(w, h));
          const tw = Math.max(1, Math.round(w * scale));
          const th = Math.max(1, Math.round(h * scale));
          const canvas = targetDoc.createElement("canvas");
          canvas.width = tw;
          canvas.height = th;
          const c2d = canvas.getContext("2d");
          if (!c2d) return null;
          c2d.imageSmoothingEnabled = true;
          c2d.drawImage(bitmap, 0, 0, tw, th);
          return { canvas, width: tw, height: th, origWidth: w, origHeight: h };
        } catch {
          // Fall back to HTMLImageElement decoding below.
        } finally {
          try { bitmap?.close?.(); } catch {}
        }
      }

      const objectUrl = URL.createObjectURL(blob);
      liveObjectUrls.add(objectUrl);
      let img = null;
      try {
        img = await new Promise((resolve, reject) => {
          const image = new Image();
          image.decoding = "async";
          image.onload = () => resolve(image);
          image.onerror = () => reject(new Error("缩略图解码失败"));
          image.src = objectUrl;
        });
        if (isDisposed?.()) return null;
        const w = Math.max(1, img.naturalWidth || img.width || 1);
        const h = Math.max(1, img.naturalHeight || img.height || 1);
        const check = budgetTracker.validateDimensions(w, h);
        if (!check.ok) return null;
        const scale = Math.min(1, maxThumbSize / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * scale));
        const th = Math.max(1, Math.round(h * scale));
        const canvas = targetDoc.createElement("canvas");
        canvas.width = tw;
        canvas.height = th;
        const c2d = canvas.getContext("2d");
        if (!c2d) return null;
        c2d.imageSmoothingEnabled = true;
        c2d.drawImage(img, 0, 0, tw, th);
        return { canvas, width: tw, height: th, origWidth: w, origHeight: h };
      } finally {
        if (img) {
          try { img.src = ""; } catch {}
        }
        URL.revokeObjectURL(objectUrl);
        liveObjectUrls.delete(objectUrl);
      }
    }).catch(() => null);

    if (!entry || isDisposed?.()) return null;
    rememberThumbnail(blobId, entry.canvas, entry.width, entry.height, entry.origWidth || 0, entry.origHeight || 0);
    return thumbnailCache.get(blobId) || entry;
  }

  function drainThumbnailQueue(refreshUI) {
    while (!isDisposed?.() && thumbnailActiveCount < maxConcurrency && thumbnailQueue.length > 0) {
      const next = thumbnailQueue.shift();
      if (!next) break;
      const { blobId, onDone } = next;
      thumbnailQueuedSet.delete(blobId);
      if (thumbnailCache.has(blobId) || thumbnailLoads.has(blobId)) continue;
      const failures = thumbnailFailures.get(blobId) || 0;
      if (failures >= 3) continue;
      thumbnailActiveCount += 1;
      thumbnailLoads.add(blobId);
      void decodeDownsampledThumbnail(blobId)
        .then(entry => {
          if (isDisposed?.()) return;
          if (entry?.canvas) {
            thumbnailFailures.delete(blobId);
          } else {
            thumbnailFailures.set(blobId, failures + 1);
          }
          if (typeof onDone === "function") onDone();
          else if (typeof refreshUI === "function") refreshUI();
          else onQueueIdleNotify?.();
        })
        .catch(() => {
          if (!isDisposed?.()) {
            thumbnailFailures.set(blobId, failures + 1);
            if (typeof onDone === "function") onDone();
            else if (typeof refreshUI === "function") refreshUI();
            else onQueueIdleNotify?.();
          }
        })
        .finally(() => {
          thumbnailLoads.delete(blobId);
          thumbnailActiveCount = Math.max(0, thumbnailActiveCount - 1);
          if (!isDisposed?.()) {
            drainThumbnailQueue(refreshUI);
          }
        });
    }
  }

  function ensureLibraryThumbnail(blobId, refreshUI, { allowEvicted = false } = {}) {
    if (!blobId || isDisposed?.() || thumbnailLoads.has(blobId) || thumbnailCache.has(blobId) || thumbnailQueuedSet.has(blobId)) {
      return;
    }
    if (!allowEvicted && thumbnailEvictedIds.has(blobId)) return;
    const failures = thumbnailFailures.get(blobId) || 0;
    if (failures >= 3) return;
    if (allowEvicted) {
      thumbnailEvictedIds.delete(blobId);
    }
    thumbnailQueuedSet.add(blobId);
    thumbnailQueue.push({ blobId, onDone: refreshUI });
    drainThumbnailQueue(refreshUI);
  }

  function ensureManualThumbnail(manualThumbIds, blobId, refreshUI) {
    if (!blobId || isDisposed?.()) return;
    if (thumbnailCache.has(blobId) || thumbnailLoads.has(blobId) || thumbnailQueuedSet.has(blobId)) return;
    thumbnailFailures.delete(blobId);
    thumbnailEvictedIds.delete(blobId);
    manualThumbIds.add(blobId);
    const settle = () => {
      manualThumbIds.delete(blobId);
      if (typeof refreshUI === "function") refreshUI();
      else onQueueIdleNotify?.();
    };
    thumbnailQueuedSet.add(blobId);
    thumbnailQueue.push({ blobId, onDone: settle });
    drainThumbnailQueue(refreshUI);
  }

  function releaseAll({ resetEvicted = true } = {}) {
    thumbnailQueue.length = 0;
    thumbnailQueuedSet.clear();
    for (const blobId of Array.from(thumbnailCache.keys())) {
      releaseThumbnail(blobId);
    }
    if (resetEvicted) {
      thumbnailEvictedIds.clear();
    }
  }

  function dispose() {
    releaseAll({ resetEvicted: true });
    thumbnailLoads.clear();
    thumbnailFailures.clear();
    for (const url of liveObjectUrls) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    liveObjectUrls.clear();
  }

  return {
    getThumbnail: decodeDownsampledThumbnail,
    peek(blobId) {
      return thumbnailCache.get(blobId) || null;
    },
    has(blobId) {
      return thumbnailCache.has(blobId);
    },
    isEvicted(blobId) {
      return thumbnailEvictedIds.has(blobId);
    },
    rememberThumbnail,
    ensureLibraryThumbnail,
    ensureManualThumbnail,
    releaseThumbnail,
    clearFailure(blobId) {
      thumbnailFailures.delete(blobId);
    },
    releaseAll,
    getStats() {
      return {
        cachedCount: thumbnailCache.size,
        totalPixels: totalThumbPixels(),
        activeCount: thumbnailActiveCount,
        queuedCount: thumbnailQueue.length,
        liveObjectUrlCount: liveObjectUrls.size,
      };
    },
    dispose,
  };
}

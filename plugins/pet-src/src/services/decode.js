import {
  DECODED_SHEET_CACHE_LIMIT,
  IMAGE_EXT_TO_MIME,
  MAX_DECODED_TOTAL_PIXELS,
  MAX_DECODE_CONCURRENCY,
  MAX_SHEET_DIMENSION,
  MAX_SHEET_PIXELS,
  base64ToBytes,
  fileExtension,
  firstNonEmptyString,
} from "../model/constants.js";
import { inferSpriteGrid } from "../model/sprite-grid.js";

export function createDecodeBudgetTracker({
  maxDecodedTotalPixels = MAX_DECODED_TOTAL_PIXELS,
  maxDecodeConcurrency = MAX_DECODE_CONCURRENCY,
  maxSheetDimension = MAX_SHEET_DIMENSION,
  maxSheetPixels = MAX_SHEET_PIXELS,
} = {}) {
  let activeCount = 0;
  let peakConcurrency = 0;
  const waiters = [];

  async function acquire() {
    if (activeCount < maxDecodeConcurrency) {
      activeCount += 1;
      if (activeCount > peakConcurrency) peakConcurrency = activeCount;
      return;
    }
    await new Promise(resolve => waiters.push(resolve));
    activeCount += 1;
    if (activeCount > peakConcurrency) peakConcurrency = activeCount;
  }

  function release() {
    activeCount = Math.max(0, activeCount - 1);
    const next = waiters.shift();
    if (next) next();
  }

  async function run(task) {
    await acquire();
    try {
      return await task();
    } finally {
      release();
    }
  }

  function validateDimensions(width, height) {
    const w = Math.max(0, Math.floor(Number(width) || 0));
    const h = Math.max(0, Math.floor(Number(height) || 0));
    if (w < 1 || h < 1) {
      return { ok: false, error: "图片尺寸无效" };
    }
    if (w > maxSheetDimension || h > maxSheetDimension || w * h > maxSheetPixels) {
      return {
        ok: false,
        error: `图集尺寸超限（${w}×${h}，上限 ${maxSheetDimension}×${maxSheetDimension} 或 ${maxSheetPixels} 像素）`,
      };
    }
    return { ok: true, width: w, height: h, pixels: w * h };
  }

  return {
    maxDecodedTotalPixels,
    maxDecodeConcurrency,
    maxSheetDimension,
    maxSheetPixels,
    run,
    validateDimensions,
    getStats() {
      return {
        activeCount,
        queuedCount: waiters.length,
        peakConcurrency,
      };
    },
  };
}

export function releaseCanvasElement(canvas) {
  if (canvas && typeof canvas === "object") {
    if (typeof canvas.getContext === "function" && !canvas.isConnected) {
      canvas.width = 0;
      canvas.height = 0;
    } else if ("src" in canvas && typeof canvas.src === "string") {
      try { canvas.src = ""; } catch {}
    }
    if (typeof canvas.close === "function") {
      try { canvas.close(); } catch {}
    }
  }
}

export function createSheetDecoder({
  ctx,
  isDisposed,
  getActiveBlobId,
  onAutoGridInferred,
  budgetTracker = createDecodeBudgetTracker(),
  cacheLimit = DECODED_SHEET_CACHE_LIMIT,
} = {}) {
  const decodedSheetCache = new Map();
  const loadingSheets = new Map();
  const liveObjectUrls = new Set();

  function releaseSheetEntry(entry) {
    if (!entry || typeof entry !== "object") return;
    releaseCanvasElement(entry.canvas);
    entry.canvas = null;
    entry.pixels = 0;
    entry.released = true;
  }

  function totalDecodedPixels() {
    let total = 0;
    for (const entry of decodedSheetCache.values()) {
      total += Number(entry?.pixels) || 0;
    }
    return total;
  }

  function pickEvictionCandidate(protectedIds) {
    for (const key of decodedSheetCache.keys()) {
      if (!protectedIds.has(key)) return key;
    }
    return null;
  }

  // P2-04: Eviction only affects the decoded canvas cache; never overwrites or persists activeSource.
  function enforceCacheBudget(justAddedBlobId = "") {
    const activeBlobId = getActiveBlobId?.() || "";
    const protectedIds = new Set();
    if (activeBlobId) protectedIds.add(activeBlobId);
    if (justAddedBlobId) protectedIds.add(justAddedBlobId);

    while (
      decodedSheetCache.size > cacheLimit
      || (decodedSheetCache.size > 1 && totalDecodedPixels() > budgetTracker.maxDecodedTotalPixels)
    ) {
      const candidate = pickEvictionCandidate(protectedIds);
      if (!candidate) break;
      const evicted = decodedSheetCache.get(candidate);
      decodedSheetCache.delete(candidate);
      releaseSheetEntry(evicted);
    }

    if (decodedSheetCache.size > cacheLimit) {
      for (const key of Array.from(decodedSheetCache.keys())) {
        if (decodedSheetCache.size <= cacheLimit) break;
        if (key === activeBlobId) continue;
        const evicted = decodedSheetCache.get(key);
        decodedSheetCache.delete(key);
        if (key === justAddedBlobId) {
          if (evicted && typeof evicted === "object") evicted.cached = false;
        } else {
          releaseSheetEntry(evicted);
        }
      }
    }
    if (decodedSheetCache.size > 1 && totalDecodedPixels() > budgetTracker.maxDecodedTotalPixels) {
      for (const key of Array.from(decodedSheetCache.keys())) {
        if (decodedSheetCache.size <= 1 || totalDecodedPixels() <= budgetTracker.maxDecodedTotalPixels) break;
        if (key === activeBlobId) continue;
        const evicted = decodedSheetCache.get(key);
        decodedSheetCache.delete(key);
        if (key === justAddedBlobId) {
          if (evicted && typeof evicted === "object") evicted.cached = false;
        } else {
          releaseSheetEntry(evicted);
        }
      }
    }
  }

  function rememberDecodedSheet(entry) {
    if (!entry || !entry.blobId) return null;
    const existing = decodedSheetCache.get(entry.blobId);
    if (existing && existing !== entry) {
      releaseSheetEntry(existing);
    }
    const pixels = Number(entry.pixels) || (Math.max(1, entry.width || 1) * Math.max(1, entry.height || 1));
    const normalized = { ...entry, pixels, cached: true, released: false };
    decodedSheetCache.delete(entry.blobId);
    decodedSheetCache.set(entry.blobId, normalized);
    enforceCacheBudget(entry.blobId);
    normalized.cached = decodedSheetCache.get(entry.blobId) === normalized;
    return normalized;
  }

  function getCachedSheet(blobId) {
    if (!blobId) return null;
    const entry = decodedSheetCache.get(blobId);
    return entry && entry.canvas && !entry.released ? entry : null;
  }

  function touchDecodedSheet(blobId) {
    const entry = getCachedSheet(blobId);
    if (entry) {
      decodedSheetCache.delete(blobId);
      decodedSheetCache.set(blobId, entry);
    }
    return entry;
  }

  async function loadImageFromObjectUrl(objectUrl, errorMessage) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(errorMessage));
      image.src = objectUrl;
    });
  }

  async function decodeImageBlobToCanvas(blobId) {
    if (!blobId || isDisposed?.()) return null;
    const cached = getCachedSheet(blobId);
    if (cached) return cached;
    if (loadingSheets.has(blobId)) return loadingSheets.get(blobId);
    if (!ctx?.storage?.blobs?.get) return null;

    const promise = budgetTracker.run(async () => {
      if (isDisposed?.()) return null;
      const data = await ctx.storage.blobs.get(blobId);
      if (isDisposed?.()) return null;
      const bytes = base64ToBytes(data.dataBase64);
      const mimeType = firstNonEmptyString(data.contentType, IMAGE_EXT_TO_MIME[fileExtension(data.name)], "image/png");
      const blob = new Blob([bytes], { type: mimeType });
      const objectUrl = URL.createObjectURL(blob);
      liveObjectUrls.add(objectUrl);

      let img = null;
      try {
        img = await loadImageFromObjectUrl(objectUrl, "图集图片解码失败，文件可能已损坏");
        if (isDisposed?.()) return null;
        const w = Math.max(1, img.naturalWidth || img.width || 1);
        const h = Math.max(1, img.naturalHeight || img.height || 1);
        const dimCheck = budgetTracker.validateDimensions(w, h);
        if (!dimCheck.ok) {
          throw new Error(dimCheck.error);
        }
        const targetDoc = typeof document !== "undefined" ? document : null;
        const offscreen = targetDoc ? targetDoc.createElement("canvas") : null;
        if (offscreen) {
          offscreen.width = w;
          offscreen.height = h;
          const offCtx = offscreen.getContext("2d");
          if (offCtx) {
            offCtx.drawImage(img, 0, 0, w, h);
          }
          try { img.src = ""; } catch {}
        }
        const entry = {
          blobId,
          canvas: offscreen || img,
          width: w,
          height: h,
          pixels: dimCheck.pixels,
          name: data.name || "",
          contentType: mimeType,
        };
        const stored = rememberDecodedSheet(entry);
        onAutoGridInferred?.(blobId, inferSpriteGrid(w, h));
        return stored || entry;
      } finally {
        URL.revokeObjectURL(objectUrl);
        liveObjectUrls.delete(objectUrl);
      }
    });

    loadingSheets.set(blobId, promise);
    try {
      return await promise;
    } finally {
      loadingSheets.delete(blobId);
    }
  }

  async function probeImageBlobDimensions(blobId) {
    if (!blobId || isDisposed?.() || !ctx?.storage?.blobs?.get) return null;
    return budgetTracker.run(async () => {
      if (isDisposed?.()) return null;
      const data = await ctx.storage.blobs.get(blobId);
      if (isDisposed?.()) return null;
      const bytes = base64ToBytes(data.dataBase64);
      const mimeType = firstNonEmptyString(data.contentType, IMAGE_EXT_TO_MIME[fileExtension(data.name)], "image/png");
      const blob = new Blob([bytes], { type: mimeType });
      const objectUrl = URL.createObjectURL(blob);
      liveObjectUrls.add(objectUrl);
      let img = null;
      try {
        img = await loadImageFromObjectUrl(objectUrl, "图集图片解码失败");
        if (isDisposed?.()) return null;
        const w = Math.max(1, img.naturalWidth || img.width || 1);
        const h = Math.max(1, img.naturalHeight || img.height || 1);
        const dimCheck = budgetTracker.validateDimensions(w, h);
        if (!dimCheck.ok) return null;
        return { width: w, height: h, pixels: dimCheck.pixels };
      } finally {
        if (img) {
          try { img.src = ""; } catch {}
        }
        URL.revokeObjectURL(objectUrl);
        liveObjectUrls.delete(objectUrl);
      }
    });
  }

  function deleteSheet(blobId) {
    const existing = decodedSheetCache.get(blobId);
    if (existing) {
      decodedSheetCache.delete(blobId);
      releaseSheetEntry(existing);
    }
  }

  function releaseInactiveSheets() {
    const activeBlobId = getActiveBlobId?.() || "";
    for (const [key, entry] of Array.from(decodedSheetCache.entries())) {
      if (key === activeBlobId) continue;
      decodedSheetCache.delete(key);
      releaseSheetEntry(entry);
    }
  }

  function releaseAllSheets() {
    for (const entry of decodedSheetCache.values()) {
      releaseSheetEntry(entry);
    }
    decodedSheetCache.clear();
  }

  function revokeAllObjectUrls() {
    for (const url of liveObjectUrls) {
      try { URL.revokeObjectURL(url); } catch {}
    }
    liveObjectUrls.clear();
  }

  function dispose() {
    releaseAllSheets();
    loadingSheets.clear();
    revokeAllObjectUrls();
  }

  return {
    budgetTracker,
    rememberDecodedSheet,
    getCachedSheet,
    touchDecodedSheet,
    decodeImageBlobToCanvas,
    probeImageBlobDimensions,
    deleteSheet,
    releaseInactiveSheets,
    releaseAllSheets,
    revokeAllObjectUrls,
    getStats() {
      return {
        cachedCount: decodedSheetCache.size,
        cachedIds: Array.from(decodedSheetCache.keys()),
        totalPixels: totalDecodedPixels(),
        liveObjectUrlCount: liveObjectUrls.size,
        ...budgetTracker.getStats(),
      };
    },
    dispose,
  };
}

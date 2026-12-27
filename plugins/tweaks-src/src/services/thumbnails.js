import { base64ToBytes } from "../utils/encoding.js";

const MAX_THUMB_SIDE = 320;
const MAX_CONCURRENCY = 2;
const OUTPUT_QUALITY = 0.86;

const ALLOWED_IMAGE_MIMES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

function normalizeId(blobId) {
  return typeof blobId === "string" ? blobId.trim() : "";
}

function normalizeContentType(raw) {
  const type = String(raw || "").toLowerCase().split(";")[0].trim();
  return ALLOWED_IMAGE_MIMES.has(type) ? type : "";
}

function revokeUrlSafe(url) {
  if (!url || typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
  try { URL.revokeObjectURL(url); } catch {}
}

function closeBitmapSafe(bitmap) {
  if (!bitmap || typeof bitmap.close !== "function") return;
  try { bitmap.close(); } catch {}
}

function releaseCanvasSafe(canvas) {
  if (!canvas) return;
  try {
    canvas.width = 0;
    canvas.height = 0;
  } catch {}
}

function computeThumbSize(srcWidth, srcHeight) {
  const w = Number(srcWidth);
  const h = Number(srcHeight);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
  const maxSide = Math.max(w, h);
  const scale = maxSide > MAX_THUMB_SIDE ? MAX_THUMB_SIDE / maxSide : 1;
  return {
    width: Math.max(1, Math.round(w * scale)),
    height: Math.max(1, Math.round(h * scale)),
  };
}

function createCanvas(width, height) {
  if (typeof document !== "undefined" && typeof document.createElement === "function") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  if (typeof OffscreenCanvas === "function") {
    return new OffscreenCanvas(width, height);
  }
  return null;
}

function canvasToBlob(canvas, contentType) {
  const outputType = contentType === "image/gif" ? "image/png" : contentType;
  const quality = outputType === "image/jpeg" || outputType === "image/webp" ? OUTPUT_QUALITY : undefined;

  if (typeof canvas.convertToBlob === "function") {
    return canvas.convertToBlob(quality === undefined ? { type: outputType } : { type: outputType, quality });
  }
  if (typeof canvas.toBlob === "function") {
    return new Promise((resolve) => {
      try {
        if (quality === undefined) {
          canvas.toBlob((blob) => resolve(blob || null), outputType);
        } else {
          canvas.toBlob((blob) => resolve(blob || null), outputType, quality);
        }
      } catch {
        resolve(null);
      }
    });
  }
  return Promise.resolve(null);
}

function hasRuntimeApis(ctx) {
  const hasCanvas = (typeof document !== "undefined" && typeof document.createElement === "function")
    || typeof OffscreenCanvas === "function";
  return Boolean(
    typeof ctx?.storage?.blobs?.get === "function"
    && typeof createImageBitmap === "function"
    && hasCanvas
    && typeof Blob === "function"
    && typeof URL !== "undefined"
    && typeof URL.createObjectURL === "function",
  );
}

export function createThumbnails(ctx) {
  const urlCache = new Map();
  const inflight = new Map();
  const queue = [];
  let activeCount = 0;
  let disposed = false;

  async function renderThumbnail(blobId, task) {
    let bitmap = null;
    let canvas = null;
    try {
      const data = await ctx.storage.blobs.get(blobId);
      if (disposed || task.cancelled) return "";
      if (typeof data?.dataBase64 !== "string" || !data.dataBase64.trim()) return "";

      const contentType = normalizeContentType(data.contentType);
      if (!contentType) return "";

      const bytes = base64ToBytes(data.dataBase64);
      if (!bytes.length) return "";

      const sourceBlob = new Blob([bytes], { type: contentType });
      bitmap = await createImageBitmap(sourceBlob);
      if (disposed || task.cancelled) return "";

      const size = computeThumbSize(bitmap.width, bitmap.height);
      if (!size) return "";

      canvas = createCanvas(size.width, size.height);
      const context = canvas?.getContext?.("2d");
      if (!context) return "";

      context.drawImage(bitmap, 0, 0, size.width, size.height);
      closeBitmapSafe(bitmap);
      bitmap = null;

      const thumbBlob = await canvasToBlob(canvas, contentType);
      if (disposed || task.cancelled || !thumbBlob || thumbBlob.size <= 0) return "";

      const url = URL.createObjectURL(thumbBlob);
      if (disposed || task.cancelled) {
        revokeUrlSafe(url);
        return "";
      }

      const prev = urlCache.get(blobId);
      if (prev && prev !== url) revokeUrlSafe(prev);
      urlCache.set(blobId, url);
      return url;
    } catch {
      return "";
    } finally {
      closeBitmapSafe(bitmap);
      releaseCanvasSafe(canvas);
    }
  }

  function pumpQueue() {
    while (!disposed && activeCount < MAX_CONCURRENCY && queue.length > 0) {
      const task = queue.shift();
      if (!task || task.cancelled) continue;
      task.started = true;
      activeCount += 1;
      renderThumbnail(task.id, task)
        .then(
          (url) => task.resolve(url),
          () => task.resolve(""),
        )
        .finally(() => {
          if (inflight.get(task.id) === task) inflight.delete(task.id);
          activeCount -= 1;
          pumpQueue();
        });
    }
  }

  function cancelTask(task) {
    if (!task || task.cancelled) return;
    task.cancelled = true;
    if (inflight.get(task.id) === task) inflight.delete(task.id);
    if (!task.started) {
      const idx = queue.indexOf(task);
      if (idx >= 0) queue.splice(idx, 1);
      task.resolve("");
    }
  }

  function get(blobId) {
    const id = normalizeId(blobId);
    if (!id || disposed || !hasRuntimeApis(ctx)) return Promise.resolve("");

    const cached = urlCache.get(id);
    if (cached) return Promise.resolve(cached);

    const existing = inflight.get(id);
    if (existing) return existing.promise;

    let resolveTask;
    const promise = new Promise((resolve) => {
      resolveTask = resolve;
    });
    const task = {
      id,
      cancelled: false,
      started: false,
      promise,
      resolve: resolveTask,
    };
    inflight.set(id, task);
    queue.push(task);
    pumpQueue();
    return promise;
  }

  function retain(ids = []) {
    if (disposed) return;
    const keep = new Set();
    if (Array.isArray(ids)) {
      for (const raw of ids) {
        const id = normalizeId(raw);
        if (id) keep.add(id);
      }
    }

    for (const [id, url] of urlCache.entries()) {
      if (!keep.has(id)) {
        revokeUrlSafe(url);
        urlCache.delete(id);
      }
    }

    for (const [id, task] of [...inflight.entries()]) {
      if (!keep.has(id)) cancelTask(task);
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;

    for (const task of [...inflight.values()]) {
      task.cancelled = true;
      if (!task.started) task.resolve("");
    }
    inflight.clear();
    queue.length = 0;

    for (const url of urlCache.values()) {
      revokeUrlSafe(url);
    }
    urlCache.clear();
  }

  return {
    get,
    dispose,
    retain,
  };
}

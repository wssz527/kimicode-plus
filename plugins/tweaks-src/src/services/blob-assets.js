import { decodeSkinShareCode, normalizeSkin, sanitizeSkinId, serializeSkinForExport } from "../model/skin-schema.js";
import { buildZipArchive } from "../model/zip-writer.js";
import { base64ToBytes, bytesToBase64, decodeUtf8, formatBytes } from "../utils/encoding.js";

export { base64ToBytes, bytesToBase64, formatBytes };

export const BLOB_MAX_FILE_BYTES = 8 * 1024 * 1024;
export const BLOB_IMPORT_ZIP_MAX_BYTES = 16 * 1024 * 1024;
export const BLOB_MAX_PLUGIN_BYTES = 32 * 1024 * 1024;
export const BLOB_MAX_COUNT = 256;

const MAX_UNPINNED_URL_CACHE = 8;

const IMAGE_EXT_TO_MIME = Object.freeze({
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
});

const AUDIO_EXT_TO_MIME = Object.freeze({
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4",
});

function fileExt(name) {
  const str = String(name || "").trim().toLowerCase();
  const idx = str.lastIndexOf(".");
  return idx >= 0 ? str.slice(idx) : "";
}

function baseName(pathStr) {
  const clean = String(pathStr || "").replace(/\\/g, "/");
  const idx = clean.lastIndexOf("/");
  return idx >= 0 ? clean.slice(idx + 1) : clean;
}

function sanitizeAssetFileName(rawName, fallbackExt = ".png") {
  const base = baseName(rawName || "").replace(/[^a-zA-Z0-9._-]+/g, "-").replace(/^-+/, "");
  if (!base) return `asset${fallbackExt}`;
  return base.slice(0, 96);
}

export function collectSkinBlobIds(skin) {
  const ids = new Set();
  if (!skin) return ids;
  const candidates = [
    skin.wallpaper?.blobId,
    skin.sticker?.blobId,
    skin.sound?.startBlobId,
    skin.sound?.completeBlobId,
    skin.sound?.approvalBlobId,
    skin.sound?.errorBlobId,
  ];
  for (const id of candidates) {
    if (typeof id === "string" && id.trim()) ids.add(id.trim());
  }
  return ids;
}

export function createBlobAssetManager(ctx) {
  // blobId -> { url, name, contentType, refs, lastUsed }
  const urlCache = new Map();
  const inflight = new Map();
  let pinnedIds = new Set();
  let useTick = 0;
  let disposed = false;

  function hasBlobApi() {
    return Boolean(ctx?.storage?.blobs?.put && ctx?.storage?.blobs?.get && ctx?.storage?.blobs?.list);
  }

  function revokeUrlSafe(url) {
    if (!url || typeof URL === "undefined" || typeof URL.revokeObjectURL !== "function") return;
    try { URL.revokeObjectURL(url); } catch {}
  }

  function evictUnusedUrls() {
    const unpinned = [];
    for (const [id, entry] of urlCache.entries()) {
      if (!pinnedIds.has(id) && (entry.refs || 0) <= 0) {
        unpinned.push([id, entry.lastUsed]);
      }
    }
    if (unpinned.length <= MAX_UNPINNED_URL_CACHE) return;
    unpinned.sort((a, b) => a[1] - b[1]);
    const toRemove = unpinned.length - MAX_UNPINNED_URL_CACHE;
    for (let i = 0; i < toRemove; i += 1) {
      revokeBlob(unpinned[i][0]);
    }
  }

  function pinActiveBlobs(nextIds = []) {
    const nextSet = new Set();
    for (const id of nextIds) {
      if (typeof id === "string" && id.trim()) nextSet.add(id.trim());
    }
    const prevPinned = pinnedIds;
    pinnedIds = nextSet;
    for (const oldId of prevPinned) {
      if (!nextSet.has(oldId)) {
        const entry = urlCache.get(oldId);
        if (entry && entry.refs > 0) entry.refs -= 1;
      }
    }
    for (const newId of nextSet) {
      if (!prevPinned.has(newId)) {
        const entry = urlCache.get(newId);
        if (entry) {
          entry.refs += 1;
          entry.lastUsed = ++useTick;
        }
      }
    }
    evictUnusedUrls();
  }

  function releaseUnpinnedBlobs() {
    for (const id of [...urlCache.keys()]) {
      if (!pinnedIds.has(id)) {
        revokeBlob(id);
      }
    }
  }

  async function listBlobs(prefix = "") {
    if (!ctx?.storage?.blobs?.list) {
      return { items: [], totalBytes: 0, quotaBytes: BLOB_MAX_PLUGIN_BYTES, maxCount: BLOB_MAX_COUNT };
    }
    const res = await ctx.storage.blobs.list(prefix);
    return {
      items: Array.isArray(res?.items) ? res.items : [],
      totalBytes: Number(res?.totalBytes) || 0,
      quotaBytes: Number(res?.quotaBytes) || BLOB_MAX_PLUGIN_BYTES,
      maxCount: Number(res?.maxCount) || BLOB_MAX_COUNT,
    };
  }

  async function uploadAssetFile(file, kind = "image", prefix = "skins/assets") {
    if (!ctx?.storage?.blobs?.put) {
      throw new Error("当前版本暂不支持保存本地素材文件");
    }
    if (!file) throw new Error("未选择文件");
    const ext = fileExt(file.name);
    const table = kind === "audio" ? AUDIO_EXT_TO_MIME : IMAGE_EXT_TO_MIME;
    const rawType = String(file.type || "").toLowerCase().split(";")[0].trim();
    const contentType = table[ext] || (Object.values(table).includes(rawType) ? rawType : "");
    if (!contentType) {
      throw new Error(
        kind === "audio"
          ? "仅支持 MP3 / WAV / OGG / WebM / M4A 音频文件"
          : "仅支持 PNG / JPG / WebP / GIF 图片文件",
      );
    }
    const size = Number(file.size) || 0;
    if (size <= 0) throw new Error("文件内容为空");
    if (size > BLOB_MAX_FILE_BYTES) {
      throw new Error(`单个文件不能超过 ${formatBytes(BLOB_MAX_FILE_BYTES)}`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const cleanName = sanitizeAssetFileName(file.name, ext || (kind === "audio" ? ".mp3" : ".png"));
    const meta = await ctx.storage.blobs.put({
      name: `${prefix}/${Date.now().toString(36)}-${cleanName}`,
      contentType,
      dataBase64: bytesToBase64(bytes),
    });
    if (typeof URL !== "undefined" && typeof Blob !== "undefined" && !disposed) {
      const prev = urlCache.get(meta.id);
      if (prev?.url) revokeUrlSafe(prev.url);
      const url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
      urlCache.set(meta.id, {
        url,
        name: meta.name,
        contentType,
        refs: pinnedIds.has(meta.id) ? 1 : 0,
        lastUsed: ++useTick,
      });
      evictUnusedUrls();
    }
    return { meta, assetName: cleanName };
  }

  async function resolveBlobUrl(blobId) {
    if (!blobId || disposed || !ctx?.storage?.blobs?.get) return "";
    const cached = urlCache.get(blobId);
    if (cached?.url) {
      cached.lastUsed = ++useTick;
      return cached.url;
    }
    if (inflight.has(blobId)) return inflight.get(blobId);

    const task = (async () => {
      try {
        const data = await ctx.storage.blobs.get(blobId);
        if (disposed || !data?.dataBase64) return "";
        const bytes = base64ToBytes(data.dataBase64);
        const contentType = data.contentType || "application/octet-stream";
        if (disposed || typeof URL === "undefined" || typeof Blob === "undefined") return "";
        const existing = urlCache.get(blobId);
        if (existing?.url) return existing.url;
        const url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
        urlCache.set(blobId, {
          url,
          name: data.name || "",
          contentType,
          refs: pinnedIds.has(blobId) ? 1 : 0,
          lastUsed: ++useTick,
        });
        evictUnusedUrls();
        return url;
      } catch {
        return "";
      } finally {
        inflight.delete(blobId);
      }
    })();

    inflight.set(blobId, task);
    return task;
  }

  async function resolveSkinAssetUrls(skin) {
    const map = new Map();
    if (!skin || disposed) return map;

    const pairs = [
      ["wallpaper", skin.wallpaper?.blobId, skin.wallpaper?.assetName],
      ["sticker", skin.sticker?.blobId, skin.sticker?.assetName],
      ["sound-start", skin.sound?.startBlobId, skin.sound?.startAssetName],
      ["sound-complete", skin.sound?.completeBlobId, skin.sound?.completeAssetName],
      ["sound-approval", skin.sound?.approvalBlobId, skin.sound?.approvalAssetName],
      ["sound-error", skin.sound?.errorBlobId, skin.sound?.errorAssetName],
    ];

    const activeIds = collectSkinBlobIds(skin);
    pinActiveBlobs(activeIds);

    await Promise.all(
      pairs.map(async ([alias, blobId, assetName]) => {
        if (!blobId) return;
        const url = await resolveBlobUrl(blobId);
        if (!url || disposed) return;
        map.set(alias, url);
        map.set(blobId, url);
        if (assetName) {
          map.set(assetName.toLowerCase(), url);
          map.set(baseName(assetName).toLowerCase(), url);
        }
      }),
    );

    return map;
  }

  async function importSkinZipFile(file) {
    if (!ctx?.storage?.blobs?.importZip || !ctx?.storage?.blobs?.get) {
      throw new Error("当前版本暂不支持导入 ZIP 皮肤包");
    }
    if (!file) throw new Error("未选择 ZIP 文件");
    const size = Number(file.size) || 0;
    if (size <= 0) throw new Error("ZIP 文件为空");
    if (size > BLOB_IMPORT_ZIP_MAX_BYTES) {
      throw new Error(`皮肤 ZIP 超过上限（最大 ${formatBytes(BLOB_IMPORT_ZIP_MAX_BYTES)}）`);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const batchId = `pack-${Date.now().toString(36)}`;
    const res = await ctx.storage.blobs.importZip({
      dataBase64: bytesToBase64(bytes),
      prefix: `skins/${batchId}`,
    });
    const importedItems = Array.isArray(res?.items) ? res.items : [];
    const rollbackAll = async () => {
      await Promise.all(importedItems.map((it) => ctx.storage.blobs.delete?.(it.id).catch(() => {})));
    };

    const skinJsonItem = importedItems.find((item) => {
      const b = baseName(item.name).toLowerCase();
      return b === "skin.json" || b === "theme.json";
    });
    if (!skinJsonItem) {
      await rollbackAll();
      throw new Error("ZIP 皮肤包缺少 skin.json 清单文件");
    }

    let rawJson;
    try {
      const fetched = await ctx.storage.blobs.get(skinJsonItem.id);
      const decodedText = decodeUtf8(base64ToBytes(fetched.dataBase64));
      try {
        rawJson = JSON.parse(decodedText);
      } catch {
        const decoded = decodeSkinShareCode(decodedText);
        if (!decoded.ok) throw new Error(decoded.error);
        rawJson = decoded.skin;
      }
    } catch {
      await rollbackAll();
      throw new Error("ZIP 内的 skin.json 解析失败，请检查 JSON 语法");
    }

    await ctx.storage.blobs.delete?.(skinJsonItem.id).catch(() => {});

    const mediaItems = importedItems.filter((item) => item.id !== skinJsonItem.id);
    const findMedia = (wantedName, fallbackPredicate) => {
      if (wantedName) {
        const target = String(wantedName).replace(/\\/g, "/").toLowerCase();
        const targetBase = baseName(target);
        const exact = mediaItems.find((item) => {
          const itemPath = String(item.name || "").toLowerCase();
          return itemPath.endsWith(`/${target}`) || baseName(itemPath) === targetBase;
        });
        if (exact) return exact;
      }
      return fallbackPredicate ? mediaItems.find(fallbackPredicate) : null;
    };

    const wallpaperBlob = findMedia(
      rawJson?.wallpaper?.assetName || rawJson?.hero,
      rawJson?.wallpaper?.mode === "blob" || rawJson?.hero
        ? (it) => String(it.contentType || "").startsWith("image/")
        : null,
    );
    const stickerBlob = findMedia(rawJson?.sticker?.assetName, null);
    const startAudio = findMedia(rawJson?.sound?.startAssetName, null);
    const completeAudio = findMedia(rawJson?.sound?.completeAssetName, null);
    const approvalAudio = findMedia(rawJson?.sound?.approvalAssetName, null);
    const errorAudio = findMedia(rawJson?.sound?.errorAssetName, null);

    const normalized = normalizeSkin({
      ...rawJson,
      id: sanitizeSkinId(rawJson?.id || batchId, batchId),
      builtin: false,
      tier: "custom",
      wallpaper: {
        ...(rawJson?.wallpaper || {}),
        mode: wallpaperBlob ? "blob" : (rawJson?.wallpaper?.mode || "none"),
        blobId: wallpaperBlob ? wallpaperBlob.id : "",
        assetName: wallpaperBlob ? baseName(wallpaperBlob.name) : (rawJson?.wallpaper?.assetName || ""),
      },
      sticker: {
        ...(rawJson?.sticker || {}),
        enabled: stickerBlob ? (rawJson?.sticker?.enabled !== false) : Boolean(rawJson?.sticker?.enabled && rawJson?.sticker?.blobId),
        blobId: stickerBlob ? stickerBlob.id : "",
        assetName: stickerBlob ? baseName(stickerBlob.name) : (rawJson?.sticker?.assetName || ""),
      },
      sound: {
        ...(rawJson?.sound || {}),
        startBlobId: startAudio ? startAudio.id : "",
        completeBlobId: completeAudio ? completeAudio.id : "",
        approvalBlobId: approvalAudio ? approvalAudio.id : "",
        errorBlobId: errorAudio ? errorAudio.id : "",
      },
    });

    return { skin: normalized, importedMediaCount: mediaItems.length };
  }

  async function exportSkinAsZip(skin) {
    const portable = serializeSkinForExport(skin, { includeBlobIds: false });
    const entries = [];

    const attachBlob = async (blobId, fallbackName, assignName) => {
      if (!blobId || !ctx?.storage?.blobs?.get) return;
      try {
        const fetched = await ctx.storage.blobs.get(blobId);
        if (!fetched?.dataBase64) return;
        const bytes = base64ToBytes(fetched.dataBase64);
        const filename = sanitizeAssetFileName(fetched.name || fallbackName, fileExt(fallbackName) || ".png");
        const entryPath = `assets/${filename}`;
        assignName(entryPath);
        entries.push({ name: entryPath, data: bytes });
      } catch {
        // skip missing blob gracefully
      }
    };

    await attachBlob(skin.wallpaper?.blobId, skin.wallpaper?.assetName || "wallpaper.webp", (p) => { portable.wallpaper.assetName = p; });
    await attachBlob(skin.sticker?.blobId, skin.sticker?.assetName || "sticker.png", (p) => { portable.sticker.assetName = p; });
    await attachBlob(skin.sound?.startBlobId, skin.sound?.startAssetName || "start.mp3", (p) => { portable.sound.startAssetName = p; });
    await attachBlob(skin.sound?.completeBlobId, skin.sound?.completeAssetName || "complete.mp3", (p) => { portable.sound.completeAssetName = p; });
    await attachBlob(skin.sound?.approvalBlobId, skin.sound?.approvalAssetName || "approval.mp3", (p) => { portable.sound.approvalAssetName = p; });
    await attachBlob(skin.sound?.errorBlobId, skin.sound?.errorAssetName || "error.mp3", (p) => { portable.sound.errorAssetName = p; });

    entries.unshift({ name: "skin.json", data: JSON.stringify(portable, null, 2) });
    const zipBytes = buildZipArchive(entries);
    return {
      bytes: zipBytes,
      filename: `${sanitizeSkinId(portable.id, "kimi-skin")}.kimi-skin.zip`,
      fileCount: entries.length,
    };
  }

  async function cleanupOrphanBlobs(customSkins = []) {
    if (!ctx?.storage?.blobs?.list || !ctx?.storage?.blobs?.delete) {
      return { deletedCount: 0, reclaimedBytes: 0 };
    }
    const referenced = new Set();
    for (const skin of customSkins) {
      for (const id of collectSkinBlobIds(skin)) referenced.add(id);
    }
    const listed = await listBlobs("");
    let deletedCount = 0;
    let reclaimedBytes = 0;
    for (const item of listed.items) {
      if (!referenced.has(item.id)) {
        await ctx.storage.blobs.delete(item.id).catch(() => {});
        revokeBlob(item.id);
        deletedCount += 1;
        reclaimedBytes += Number(item.size) || 0;
      }
    }
    return { deletedCount, reclaimedBytes };
  }

  function revokeBlob(blobId) {
    const entry = urlCache.get(blobId);
    if (entry?.url) {
      revokeUrlSafe(entry.url);
      urlCache.delete(blobId);
    }
  }

  function getActiveBlobUrlCount() {
    return urlCache.size;
  }

  function detachActiveUrls() {
    if (disposed) return [];
    disposed = true;
    const urls = [];
    for (const entry of urlCache.values()) {
      if (entry?.url) urls.push(entry.url);
    }
    urlCache.clear();
    inflight.clear();
    pinnedIds.clear();
    return urls;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    for (const entry of urlCache.values()) {
      revokeUrlSafe(entry?.url);
    }
    urlCache.clear();
    inflight.clear();
    pinnedIds.clear();
  }

  return {
    hasBlobApi,
    listBlobs,
    uploadAssetFile,
    resolveBlobUrl,
    resolveSkinAssetUrls,
    pinActiveBlobs,
    releaseUnpinnedBlobs,
    importSkinZipFile,
    exportSkinAsZip,
    cleanupOrphanBlobs,
    revokeBlob,
    getActiveBlobUrlCount,
    detachActiveUrls,
    dispose,
  };
}

import {
  ALLOWED_IMAGE_MIMES,
  BLOB_IMPORT_ZIP_MAX_BYTES,
  BLOB_IMPORT_ZIP_MAX_FILES,
  BLOB_MAX_COUNT,
  BLOB_MAX_FILE_BYTES,
  BLOB_MAX_PLUGIN_BYTES,
  IMAGE_EXT_TO_MIME,
  MAX_SHEET_DIMENSION,
  MAX_SHEET_PIXELS,
  base64ToBytes,
  baseName,
  bytesToBase64,
  dirName,
  errorText,
  fileExtension,
  formatBytes,
  isImageBlob,
  isMetaJsonBlob,
  sanitizeBlobFileName,
} from "../model/constants.js";
import { inferSpriteGrid, parseMetaJson } from "../model/sprite-grid.js";

const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CD_SIG = 0x02014b50;
const ZIP_LOCAL_SIG = 0x04034b50;

function readUint16LE(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32LE(bytes, offset) {
  return (
    bytes[offset]
    | (bytes[offset + 1] << 8)
    | (bytes[offset + 2] << 16)
    | ((bytes[offset + 3] << 24) >>> 0)
  ) >>> 0;
}

export function validateImportFile(file, {
  remainingBytes = BLOB_MAX_PLUGIN_BYTES,
  remainingCount = BLOB_MAX_COUNT,
  maxFileBytes = BLOB_MAX_FILE_BYTES,
  maxZipBytes = BLOB_IMPORT_ZIP_MAX_BYTES,
} = {}) {
  const name = String(file?.name || "未命名文件");
  const size = Number(file?.size);
  const ext = fileExtension(name);
  const rawType = String(file?.type || "").toLowerCase().split(";")[0].trim();
  const isZip = ext === ".zip" || rawType === "application/zip" || rawType === "application/x-zip-compressed";

  if (isZip) {
    if (!Number.isFinite(size) || size <= 0) {
      return { ok: false, kind: "zip", error: "ZIP 文件为空，无法导入" };
    }
    if (size > maxZipBytes) {
      return {
        ok: false,
        kind: "zip",
        error: `ZIP 体积超限（${formatBytes(size)}，上限 ${formatBytes(maxZipBytes)}）`,
      };
    }
    if (remainingCount < 1) {
      return { ok: false, kind: "zip", error: "图集数量配额已满，请先删除旧图集后再导入" };
    }
    if (size > remainingBytes) {
      return {
        ok: false,
        kind: "zip",
        error: `剩余存储配额不足（需要至少 ${formatBytes(size)}，剩余 ${formatBytes(Math.max(0, remainingBytes))}）`,
      };
    }
    return { ok: true, kind: "zip", mimeType: "application/zip", estimatedBytes: size };
  }

  const mimeType = IMAGE_EXT_TO_MIME[ext] || (ALLOWED_IMAGE_MIMES.has(rawType) ? rawType : "");
  if (!mimeType) {
    return {
      ok: false,
      kind: "unsupported",
      error: "不支持的文件格式（仅支持 .zip / .webp / .png / .gif / .jpg）",
    };
  }
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, kind: "image", error: "图片文件为空，无法导入" };
  }
  if (size > maxFileBytes) {
    return {
      ok: false,
      kind: "image",
      error: `单图体积超限（${formatBytes(size)}，上限 ${formatBytes(maxFileBytes)}）`,
    };
  }
  if (remainingCount < 1) {
    return { ok: false, kind: "image", error: "图集数量配额已满，请先删除旧图集后再导入" };
  }
  if (size > remainingBytes) {
    return {
      ok: false,
      kind: "image",
      error: `剩余存储配额不足（文件 ${formatBytes(size)}，剩余 ${formatBytes(Math.max(0, remainingBytes))}）`,
    };
  }
  return { ok: true, kind: "image", mimeType, estimatedBytes: size };
}

export function inspectZipArchiveBudget(bytes, {
  maxZipBytes = BLOB_IMPORT_ZIP_MAX_BYTES,
  maxFileBytes = BLOB_MAX_FILE_BYTES,
  maxZipFiles = BLOB_IMPORT_ZIP_MAX_FILES,
  remainingBytes = BLOB_MAX_PLUGIN_BYTES,
  remainingCount = BLOB_MAX_COUNT,
} = {}) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 22) {
    return { ok: false, error: "ZIP 压缩包格式无效或文件不完整" };
  }
  if (bytes.length > maxZipBytes) {
    return {
      ok: false,
      error: `ZIP 体积超限（${formatBytes(bytes.length)}，上限 ${formatBytes(maxZipBytes)}）`,
    };
  }

  const minEocdOffset = Math.max(0, bytes.length - 22 - 65535);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minEocdOffset; i -= 1) {
    if (readUint32LE(bytes, i) === ZIP_EOCD_SIG) {
      const commentLen = readUint16LE(bytes, i + 20);
      if (i + 22 + commentLen === bytes.length) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset < 0) {
    const firstSig = readUint32LE(bytes, 0);
    if (firstSig !== ZIP_LOCAL_SIG && firstSig !== ZIP_EOCD_SIG) {
      return { ok: false, error: "ZIP 压缩包格式无效（缺少有效文件头）" };
    }
    return { ok: false, error: "ZIP 压缩包目录结构损坏或截断" };
  }

  const totalEntries = readUint16LE(bytes, eocdOffset + 10);
  const cdSize = readUint32LE(bytes, eocdOffset + 12);
  const cdOffset = readUint32LE(bytes, eocdOffset + 16);

  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    return { ok: false, error: "不支持超大 ZIP64 归档，请拆分后导入" };
  }
  if (cdOffset + cdSize > eocdOffset) {
    return { ok: false, error: "ZIP 压缩包中央目录越界，已拒绝导入" };
  }

  const decoder = new TextDecoder("utf-8", { fatal: false });
  let cursor = cdOffset;
  const cdEnd = cdOffset + cdSize;
  let fileCount = 0;
  let imageCount = 0;
  let totalUncompressedBytes = 0;

  for (let i = 0; i < totalEntries && cursor < cdEnd; i += 1) {
    if (cursor + 46 > cdEnd || readUint32LE(bytes, cursor) !== ZIP_CD_SIG) {
      return { ok: false, error: "ZIP 压缩包目录项损坏，已拒绝导入" };
    }
    const uncompressedSize = readUint32LE(bytes, cursor + 24);
    const nameLen = readUint16LE(bytes, cursor + 28);
    const extraLen = readUint16LE(bytes, cursor + 30);
    const commentLen = readUint16LE(bytes, cursor + 32);
    const nameStart = cursor + 46;
    const nextCursor = nameStart + nameLen + extraLen + commentLen;
    if (nextCursor > cdEnd) {
      return { ok: false, error: "ZIP 目录项长度异常，已拒绝导入" };
    }

    const entryName = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    cursor = nextCursor;

    if (entryName.endsWith("/")) continue;
    if (entryName.startsWith("/") || entryName.includes("\\") || /(^|\/)\.\.(\/|$)/.test(entryName)) {
      return { ok: false, error: `ZIP 包含不安全路径（${entryName}），已拒绝导入` };
    }
    if (entryName.startsWith("__MACOSX/") || baseName(entryName).startsWith("._")) {
      continue;
    }

    fileCount += 1;
    if (fileCount > maxZipFiles) {
      return {
        ok: false,
        error: `ZIP 文件数超限（超过 ${maxZipFiles} 个文件上限）`,
      };
    }
    if (uncompressedSize > maxFileBytes) {
      return {
        ok: false,
        error: `ZIP 内文件「${baseName(entryName)}」解压后超限（${formatBytes(uncompressedSize)}，单文件上限 ${formatBytes(maxFileBytes)}）`,
      };
    }
    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > maxZipBytes) {
      return {
        ok: false,
        error: `ZIP 解压后总大小超限（>${formatBytes(maxZipBytes)}，疑似异常压缩包），已拒绝导入`,
      };
    }

    const ext = fileExtension(entryName);
    if (IMAGE_EXT_TO_MIME[ext]) {
      imageCount += 1;
    }
  }

  if (fileCount === 0) {
    return { ok: false, error: "ZIP 压缩包为空，未包含可导入文件" };
  }
  if (fileCount > remainingCount) {
    return {
      ok: false,
      error: `ZIP 包含 ${fileCount} 个文件，超出剩余数量配额（剩余 ${Math.max(0, remainingCount)} 项）`,
    };
  }
  if (totalUncompressedBytes > remainingBytes) {
    return {
      ok: false,
      error: `ZIP 解压预计需要 ${formatBytes(totalUncompressedBytes)}，超出剩余存储配额（剩余 ${formatBytes(Math.max(0, remainingBytes))}）`,
    };
  }

  return {
    ok: true,
    fileCount,
    imageCount,
    totalUncompressedBytes,
  };
}

export function createBlobImportService({
  ctx,
  state,
  isDisposed,
  decoder,
  getActiveSheetConfig,
  setSheetConfig,
  persistSheetConfigs,
  persistActiveSource,
  refreshBlobList,
  ensureActiveSheetLoaded,
  setNotice,
  triggerTempAction,
  notifyPanels,
  notifyAllUI,
} = {}) {
  async function importFiles(fileList) {
    if (isDisposed?.() || !fileList || fileList.length === 0) return;
    if (!ctx?.storage?.blobs) {
      setNotice("error", "当前宿主未启用 Blob 二进制存储能力（storage:blob）。");
      return;
    }

    const files = Array.from(fileList);
    state.importing = true;
    state.importReport = {
      inProgress: true,
      total: files.length,
      completed: 0,
      currentFile: "",
      importedCount: 0,
      failedCount: 0,
      preservedPrevious: false,
      items: files.map(file => ({
        name: String(file?.name || "未命名文件"),
        status: "pending",
        reason: "",
        detail: "",
        blobId: "",
      })),
    };
    notifyPanels();

    let reservedBytes = Math.max(0, Number(state.blobTotalBytes) || 0);
    let reservedCount = Array.isArray(state.blobs) ? state.blobs.length : 0;
    const quotaBytes = Number(state.blobQuotaBytes) || BLOB_MAX_PLUGIN_BYTES;
    const maxCount = Number(state.blobMaxCount) || BLOB_MAX_COUNT;

    const importedImages = [];
    const errors = [];

    const markItem = (index, patch) => {
      if (!state.importReport?.items?.[index]) return;
      state.importReport.items[index] = { ...state.importReport.items[index], ...patch };
      if (patch.status === "ok") {
        state.importReport.importedCount += 1;
        state.importReport.completed += 1;
      } else if (patch.status === "error") {
        state.importReport.failedCount += 1;
        state.importReport.completed += 1;
      }
      notifyPanels();
    };

    try {
      for (let i = 0; i < files.length; i += 1) {
        if (isDisposed?.()) break;
        const file = files[i];
        const fileName = String(file?.name || "未命名文件");
        state.importReport.currentFile = fileName;
        markItem(i, { status: "importing", detail: "检查格式与配额…" });

        const preCheck = validateImportFile(file, {
          remainingBytes: Math.max(0, quotaBytes - reservedBytes),
          remainingCount: Math.max(0, maxCount - reservedCount),
        });
        if (!preCheck.ok) {
          errors.push(`${fileName}：${preCheck.error}`);
          markItem(i, { status: "error", reason: preCheck.error, detail: "" });
          continue;
        }

        if (preCheck.kind === "zip") {
          markItem(i, { detail: "校验 ZIP 目录与解压大小…" });
          let buf;
          try {
            buf = await file.arrayBuffer();
          } catch (cause) {
            const msg = `读取文件失败：${errorText(cause)}`;
            errors.push(`${fileName}：${msg}`);
            markItem(i, { status: "error", reason: msg, detail: "" });
            continue;
          }
          if (isDisposed?.()) break;
          const rawBytes = new Uint8Array(buf);
          const zipBudget = inspectZipArchiveBudget(rawBytes, {
            remainingBytes: Math.max(0, quotaBytes - reservedBytes),
            remainingCount: Math.max(0, maxCount - reservedCount),
          });
          if (!zipBudget.ok) {
            errors.push(`${fileName}：${zipBudget.error}`);
            markItem(i, { status: "error", reason: zipBudget.error, detail: "" });
            continue;
          }

          const estBytes = Math.max(rawBytes.length, zipBudget.totalUncompressedBytes);
          const estFiles = zipBudget.fileCount;
          reservedBytes += estBytes;
          reservedCount += estFiles;

          markItem(i, { detail: `解压并上传（预计 ${estFiles} 项）…` });
          let res;
          try {
            const dataBase64 = bytesToBase64(rawBytes);
            res = await ctx.storage.blobs.importZip({
              dataBase64,
              prefix: "pet-pack/",
            });
          } catch (cause) {
            reservedBytes = Math.max(0, reservedBytes - estBytes);
            reservedCount = Math.max(0, reservedCount - estFiles);
            const msg = `ZIP 导入失败：${errorText(cause)}`;
            errors.push(`${fileName}：${msg}`);
            markItem(i, { status: "error", reason: msg, detail: "" });
            continue;
          }
          if (isDisposed?.()) break;

          const items = Array.isArray(res?.items) ? res.items : [];
          const actualBytes = items.reduce((sum, item) => sum + (Number(item?.size) || 0), 0);
          reservedBytes = Math.max(0, reservedBytes - estBytes + actualBytes);
          reservedCount = Math.max(0, reservedCount - estFiles + items.length);

          const jsonBlobs = items.filter(isMetaJsonBlob);
          const imgBlobs = items.filter(isImageBlob);

          const metaByDir = new Map();
          const metaByImageName = new Map();
          let fallbackMeta = null;

          for (const jb of jsonBlobs) {
            try {
              const rawBlob = await ctx.storage.blobs.get(jb.id);
              const text = new TextDecoder("utf-8").decode(base64ToBytes(rawBlob.dataBase64));
              const meta = parseMetaJson(text);
              if (!meta) continue;
              metaByDir.set(dirName(jb.name), meta);
              if (meta.image) {
                metaByImageName.set(baseName(meta.image).toLowerCase(), meta);
              }
              if (!fallbackMeta) fallbackMeta = meta;
            } catch {
              // ignore non-metadata JSON
            }
          }

          let zipAccepted = 0;
          const zipSkippedReasons = [];
          for (const imgMeta of imgBlobs) {
            const matchedMeta = metaByImageName.get(baseName(imgMeta.name).toLowerCase())
              || metaByDir.get(dirName(imgMeta.name))
              || fallbackMeta;
            const dims = await decoder.probeImageBlobDimensions(imgMeta.id).catch(() => null);
            if (!dims) {
              await ctx.storage.blobs.delete?.(imgMeta.id).catch(() => {});
              reservedBytes = Math.max(0, reservedBytes - (Number(imgMeta.size) || 0));
              reservedCount = Math.max(0, reservedCount - 1);
              const skipMsg = `${baseName(imgMeta.name)} 解码失败或超过尺寸上限（${MAX_SHEET_DIMENSION}×${MAX_SHEET_DIMENSION}）`;
              zipSkippedReasons.push(skipMsg);
              errors.push(skipMsg);
              continue;
            }
            setSheetConfig(imgMeta.id, inferSpriteGrid(dims.width, dims.height, matchedMeta));
            importedImages.push(imgMeta);
            zipAccepted += 1;
          }

          if (zipAccepted === 0) {
            const reason = imgBlobs.length === 0
              ? "解包完成，但未发现 .webp/.png/.gif/.jpg 图集图片"
              : (zipSkippedReasons[0] || "图包内图片均解码失败或超限");
            if (imgBlobs.length === 0) errors.push(`${fileName}：${reason}`);
            markItem(i, { status: "error", reason, detail: "" });
          } else {
            markItem(i, {
              status: "ok",
              blobId: importedImages[importedImages.length - zipAccepted]?.id || "",
              detail: zipSkippedReasons.length > 0
                ? `已导入 ${zipAccepted} 张（跳过 ${zipSkippedReasons.length} 张超限/损坏图）`
                : `已导入 ${zipAccepted} 张图集`,
            });
          }
          continue;
        }

        reservedBytes += preCheck.estimatedBytes;
        reservedCount += 1;
        markItem(i, { detail: "读取并上传图片…" });

        let meta;
        try {
          const buf = await file.arrayBuffer();
          if (isDisposed?.()) break;
          const rawBytes = new Uint8Array(buf);
          if (rawBytes.length > BLOB_MAX_FILE_BYTES) {
            throw new Error(`单图体积超限（${formatBytes(rawBytes.length)}，上限 ${formatBytes(BLOB_MAX_FILE_BYTES)}）`);
          }
          const dataBase64 = bytesToBase64(rawBytes);
          meta = await ctx.storage.blobs.put({
            name: sanitizeBlobFileName(fileName, "pet-sheet/"),
            contentType: preCheck.mimeType,
            dataBase64,
          });
        } catch (cause) {
          reservedBytes = Math.max(0, reservedBytes - preCheck.estimatedBytes);
          reservedCount = Math.max(0, reservedCount - 1);
          const msg = errorText(cause);
          errors.push(`${fileName}：${msg}`);
          markItem(i, { status: "error", reason: msg, detail: "" });
          continue;
        }
        if (isDisposed?.()) break;

        markItem(i, { detail: "校验分辨率并识别动作网格…" });
        const dims = await decoder.probeImageBlobDimensions(meta.id).catch(() => null);
        if (!dims) {
          await ctx.storage.blobs.delete?.(meta.id).catch(() => {});
          reservedBytes = Math.max(0, reservedBytes - preCheck.estimatedBytes);
          reservedCount = Math.max(0, reservedCount - 1);
          const msg = `解码失败或超过尺寸上限（${MAX_SHEET_DIMENSION}×${MAX_SHEET_DIMENSION} / ${MAX_SHEET_PIXELS} 像素），已拒绝导入`;
          errors.push(`${fileName}：${msg}`);
          markItem(i, { status: "error", reason: msg, detail: "" });
          continue;
        }

        const grid = inferSpriteGrid(dims.width, dims.height);
        setSheetConfig(meta.id, grid);
        importedImages.push(meta);
        const specText = grid.spec === "codex-11" ? "11 行" : (grid.spec === "codex-9" ? "9 行" : `${grid.rows} 行`);
        markItem(i, {
          status: "ok",
          blobId: meta.id,
          detail: `${dims.width}×${dims.height} · ${specText} × ${grid.cols} 帧`,
        });
      }

      if (importedImages.length > 0 && !isDisposed?.()) {
        const first = importedImages[0];
        const prevSource = { ...state.activeSource };
        state.activeSource = { type: "blob", blobId: first.id };
        state.activeSheetError = "";
        await Promise.all([persistSheetConfigs(), persistActiveSource()]);
        await refreshBlobList();
        const loaded = await ensureActiveSheetLoaded({ fallbackSource: prevSource });
        if (!loaded && state.activeSource.type === "blob" && state.activeSource.blobId === first.id) {
          state.activeSource = prevSource;
          await persistActiveSource();
        }
      } else if (!isDisposed?.()) {
        state.importReport.preservedPrevious = true;
      }

      if (!isDisposed?.()) {
        if (errors.length > 0 && importedImages.length === 0) {
          setNotice("error", `导入未成功（已保留原有形象）：${errors[0]}`);
        } else if (errors.length > 0) {
          setNotice("success", `已导入 ${importedImages.length} 张图集并启用（${errors.length} 项未通过：${errors[0]}）`);
        } else if (importedImages.length > 0) {
          const cfg = getActiveSheetConfig(importedImages[0].id);
          const specText = cfg.spec === "codex-11" ? "Codex 11 行" : (cfg.spec === "codex-9" ? "Codex 9 行" : `${cfg.rows} 行`);
          setNotice("success", `已导入 ${importedImages.length} 张图集并启用（${specText} × ${cfg.cols} 帧）`);
          triggerTempAction("greet", "新形象已就位！", 2200);
        }
      }
    } catch (cause) {
      if (!isDisposed?.()) {
        if (state.importReport) state.importReport.preservedPrevious = importedImages.length === 0;
        setNotice("error", `导入失败（已保留原有形象）：${errorText(cause)}`);
      }
    } finally {
      if (!isDisposed?.()) {
        state.importing = false;
        if (state.importReport) {
          state.importReport.inProgress = false;
          state.importReport.currentFile = "";
        }
        notifyAllUI();
      }
    }
  }

  return { importFiles };
}

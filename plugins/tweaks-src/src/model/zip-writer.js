import { encodeUtf8 } from "../utils/encoding.js";

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return encodeUtf8(value);
}

function writeU16(view, offset, value) {
  view.setUint16(offset, value & 0xffff, true);
}

function writeU32(view, offset, value) {
  view.setUint32(offset, value >>> 0, true);
}

function sanitizeZipEntryName(rawName) {
  const normalized = String(rawName || "")
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .split("/")
    .filter((seg) => seg && seg !== "." && seg !== "..")
    .join("/");
  return normalized || "file.bin";
}

export function buildZipArchive(entries) {
  const normalized = [];
  const seenNames = new Set();

  for (const item of Array.isArray(entries) ? entries : []) {
    if (!item || !item.name) continue;
    const name = sanitizeZipEntryName(item.name);
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    const nameBytes = encodeUtf8(name);
    const data = toBytes(item.data);
    const checksum = crc32(data);
    normalized.push({ nameBytes, data, checksum });
  }

  let localTotal = 0;
  let centralTotal = 0;
  for (const entry of normalized) {
    localTotal += 30 + entry.nameBytes.length + entry.data.length;
    centralTotal += 46 + entry.nameBytes.length;
  }
  const output = new Uint8Array(localTotal + centralTotal + 22);
  const view = new DataView(output.buffer);

  const offsets = [];
  let cursor = 0;
  for (const entry of normalized) {
    offsets.push(cursor);
    writeU32(view, cursor, 0x04034b50);
    writeU16(view, cursor + 4, 20);
    writeU16(view, cursor + 6, 0x0800);
    writeU16(view, cursor + 8, 0);
    writeU16(view, cursor + 10, 0);
    writeU16(view, cursor + 12, 0x0021);
    writeU32(view, cursor + 14, entry.checksum);
    writeU32(view, cursor + 18, entry.data.length);
    writeU32(view, cursor + 22, entry.data.length);
    writeU16(view, cursor + 26, entry.nameBytes.length);
    writeU16(view, cursor + 28, 0);
    cursor += 30;
    output.set(entry.nameBytes, cursor);
    cursor += entry.nameBytes.length;
    output.set(entry.data, cursor);
    cursor += entry.data.length;
  }

  const centralStart = cursor;
  for (let i = 0; i < normalized.length; i += 1) {
    const entry = normalized[i];
    writeU32(view, cursor, 0x02014b50);
    writeU16(view, cursor + 4, 20);
    writeU16(view, cursor + 6, 20);
    writeU16(view, cursor + 8, 0x0800);
    writeU16(view, cursor + 10, 0);
    writeU16(view, cursor + 12, 0);
    writeU16(view, cursor + 14, 0x0021);
    writeU32(view, cursor + 16, entry.checksum);
    writeU32(view, cursor + 20, entry.data.length);
    writeU32(view, cursor + 24, entry.data.length);
    writeU16(view, cursor + 28, entry.nameBytes.length);
    writeU16(view, cursor + 30, 0);
    writeU16(view, cursor + 32, 0);
    writeU16(view, cursor + 34, 0);
    writeU16(view, cursor + 36, 0);
    writeU32(view, cursor + 38, 0);
    writeU32(view, cursor + 42, offsets[i]);
    cursor += 46;
    output.set(entry.nameBytes, cursor);
    cursor += entry.nameBytes.length;
  }

  writeU32(view, cursor, 0x06054b50);
  writeU16(view, cursor + 4, 0);
  writeU16(view, cursor + 6, 0);
  writeU16(view, cursor + 8, normalized.length);
  writeU16(view, cursor + 10, normalized.length);
  writeU32(view, cursor + 12, centralTotal);
  writeU32(view, cursor + 16, centralStart);
  writeU16(view, cursor + 20, 0);

  return output;
}

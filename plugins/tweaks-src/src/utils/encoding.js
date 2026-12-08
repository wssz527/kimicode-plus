export const sharedEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
export const sharedDecoder = typeof TextDecoder === "function" ? new TextDecoder() : null;

export function encodeUtf8(text) {
  const str = String(text ?? "");
  return sharedEncoder ? sharedEncoder.encode(str) : new TextEncoder().encode(str);
}

export function decodeUtf8(bytes) {
  return sharedDecoder ? sharedDecoder.decode(bytes) : new TextDecoder().decode(bytes);
}

export function estimateUtf8Bytes(value) {
  const json = typeof value === "string" ? value : JSON.stringify(value);
  return sharedEncoder ? sharedEncoder.encode(json).byteLength : json.length * 2;
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < arr.length; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(String(b64 || ""));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function utf8ToBase64Url(text) {
  return bytesToBase64(encodeUtf8(text)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlToUtf8(b64url) {
  const standard = String(b64url || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = standard + "=".repeat((4 - (standard.length % 4)) % 4);
  return decodeUtf8(base64ToBytes(padded));
}

export function formatBytes(bytes) {
  const num = Number(bytes) || 0;
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KiB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MiB`;
}

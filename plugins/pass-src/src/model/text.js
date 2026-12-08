function errorText(cause) {
  if (!cause) return "未知错误";
  if (typeof cause === "string") return cause;
  if (cause instanceof Error && cause.message) return cause.message;
  if (typeof cause === "object" && typeof cause.message === "string" && cause.message) {
    return cause.message;
  }
  return String(cause);
}

function firstNonEmptyString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim()) return val.trim();
  }
  return "";
}

// 路径/工作目录提取专用：空值判断用 trim 后长度，但原样返回不 trim——
// 带首尾空格是合法 POSIX 目录名，trim 会改写并破坏路径边界校验。
function firstNonEmptyRawString(...values) {
  for (const val of values) {
    if (typeof val === "string" && val.trim().length > 0) return val;
  }
  return "";
}

// 512 上限按 UTF-8 字节计（与宿主 Go 侧 utf8 字节校验对齐），
// JavaScript .length 是 UTF-16 码元数，中文等多字节字符会漏判。
const sharedTextEncoder = typeof TextEncoder === "function" ? new TextEncoder() : null;
function utf8ByteLength(str) {
  const text = String(str ?? "");
  if (sharedTextEncoder) return sharedTextEncoder.encode(text).length;
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length
      && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff) {
      bytes += 4;
      i += 1;
    } else bytes += 3;
  }
  return bytes;
}

export { errorText, firstNonEmptyString, firstNonEmptyRawString, utf8ByteLength };

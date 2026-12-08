const WINDOWS_ABS_RE = /^[A-Za-z]:[\\/]/;
const WINDOWS_DRIVE_REL_RE = /^[A-Za-z]:(?![\\/])/;

function isWindowsPath(raw) {
  return typeof raw === "string" && (WINDOWS_ABS_RE.test(raw) || raw.startsWith("\\\\"));
}

function hasWindowsPathSyntax(command) {
  return typeof command === "string" && /(?:^|[\s=])(?:[A-Za-z]:\\|\\\\)/.test(command);
}

function normalizePath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return "";

  const isWinAbs = WINDOWS_ABS_RE.test(rawPath);
  const isUnc = rawPath.startsWith("\\\\");
  if (isUnc) return "";

  const unified = isWinAbs ? rawPath.replace(/\\/g, "/") : rawPath;
  let prefix = "";
  let rest = unified;
  if (isWinAbs) {
    prefix = `${unified[0].toLowerCase()}:/`;
    rest = unified.slice(3);
  } else if (unified.startsWith("/")) {
    prefix = "/";
    rest = unified.slice(1);
  }

  const segments = rest.split("/");
  const stack = [];
  for (const seg of segments) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") {
        stack.pop();
      } else if (!prefix) {
        stack.push("..");
      }
      continue;
    }
    stack.push(seg);
  }

  if (prefix) {
    return stack.length > 0 ? `${prefix}${stack.join("/")}` : prefix;
  }
  return stack.length > 0 ? stack.join("/") : ".";
}

function isAbsolutePath(rawPath) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return false;
  return rawPath.startsWith("/") || WINDOWS_ABS_RE.test(rawPath);
}

function isRootPath(normalized) {
  return normalized === "/" || /^[a-z]:\/$/.test(normalized);
}

function hasDotDotSegment(rawPath, { windows = false } = {}) {
  if (typeof rawPath !== "string" || !rawPath.trim()) return false;
  const unified = (windows || isWindowsPath(rawPath)) ? rawPath.replace(/\\/g, "/") : rawPath;
  return unified.split("/").some(seg => seg === "..");
}

function isHomeReference(rawPath) {
  if (typeof rawPath !== "string") return false;
  const trimmed = rawPath.trim();
  return trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\") || /^~[A-Za-z0-9._-]+(?:[\\/]|$)/.test(trimmed);
}

function isPathWithinCwd(targetPath, sessionCwd) {
  if (typeof targetPath !== "string" || typeof sessionCwd !== "string") return false;
  if (!targetPath.trim() || !sessionCwd.trim()) return false;
  const targetRaw = targetPath;
  const baseRaw = sessionCwd;
  if (isHomeReference(targetRaw) || targetRaw.startsWith("\\\\")) return false;
  if (!isAbsolutePath(baseRaw)) return false;

  const baseNorm = normalizePath(baseRaw);
  if (!baseNorm || isRootPath(baseNorm)) return false;

  if (hasDotDotSegment(targetRaw, { windows: isWindowsPath(baseRaw) || isWindowsPath(targetRaw) })) return false;
  if (isWindowsPath(baseRaw) && (targetRaw.startsWith("\\") || WINDOWS_DRIVE_REL_RE.test(targetRaw))) return false;
  if (isWindowsPath(baseRaw) !== isWindowsPath(targetRaw) && isAbsolutePath(targetRaw)) return false;

  let resolved;
  const isWinBase = /^[a-z]:\//.test(baseNorm);
  if (isAbsolutePath(targetRaw)) {
    resolved = normalizePath(targetRaw);
  } else {
    const relPart = isWinBase ? targetRaw.replace(/\\/g, "/") : targetRaw;
    const joined = `${baseNorm.replace(/\/+$/, "")}/${relPart}`;
    resolved = normalizePath(joined);
  }

  if (!resolved) return false;
  const cmpBase = isWinBase ? baseNorm.toLowerCase() : baseNorm;
  const cmpResolved = isWinBase ? resolved.toLowerCase() : resolved;
  return cmpResolved === cmpBase || cmpResolved.startsWith(`${cmpBase}/`);
}


function checkCommandPaths(tokens, sessionCwd, effectiveCwd) {
  const baseCwd = effectiveCwd || sessionCwd;
  const isWinSession = isWindowsPath(sessionCwd) || isWindowsPath(baseCwd);
  const values = tokens.map(t => t.value);
  const pathAcceptingFlags = new Set([
    "-C", "--prefix", "--cwd", "--dir", "--directory",
    "-f", "--file", "--ignore-file", "--ignore-file-case-insensitive",
    "-files0-from", "--files0-from", "--exclude-from", "--include-from",
    "-o", "--output",
  ]);

  const validateCandidate = (rawVal, requireInside = false) => {
    if (!rawVal) return "";
    if (rawVal.startsWith("\\\\")) {
      return `路径包含网络共享路径（${rawVal}），拒绝越界访问`;
    }
    if (isWinSession && (rawVal.startsWith("\\") || WINDOWS_DRIVE_REL_RE.test(rawVal))) {
      return `检测到 Windows 跨盘符或盘根路径（${rawVal}），拒绝越界访问`;
    }
    if (isHomeReference(rawVal)) {
      return `路径包含家目录引用（${rawVal}），无法确认位于绑定目录内`;
    }
    if (hasDotDotSegment(rawVal, { windows: isWinSession })) {
      return `检测到上级目录逃逸路径（${rawVal}），已拦截`;
    }
    if (!WINDOWS_ABS_RE.test(rawVal) && rawVal.includes(":") && !rawVal.includes("://")) {
      const afterColon = rawVal.slice(rawVal.indexOf(":") + 1);
      if (afterColon && (hasDotDotSegment(afterColon, { windows: isWinSession }) || isHomeReference(afterColon))) {
        return `检测到越界路径引用（${rawVal}），已拦截`;
      }
    }
    if (isAbsolutePath(rawVal)) {
      if (!isPathWithinCwd(rawVal, sessionCwd)) {
        return `绝对路径越界（${rawVal} 不在绑定目录 ${sessionCwd} 内）`;
      }
      return "";
    }
    if (requireInside) {
      const relPart = isWinSession ? rawVal.replace(/\\/g, "/") : rawVal;
      const joined = `${normalizePath(baseCwd).replace(/\/+$/, "")}/${relPart}`;
      if (!isPathWithinCwd(joined, sessionCwd)) {
        return `参数目录越界（${rawVal} 不在绑定目录 ${sessionCwd} 内）`;
      }
    }
    return "";
  };

  // 规范化后的工作目录必须为绝对路径，且任何以绝对路径形式引用的位置都必须落在目录内。
  const normBase = normalizePath(baseCwd || sessionCwd);
  if (!normBase || !isAbsolutePath(baseCwd || sessionCwd) || isRootPath(normBase)) {
    return "绑定工作目录无效，拒绝放行命令";
  }

  for (let i = 1; i < values.length; i += 1) {
    const arg = values[i];
    if (!arg) continue;
    if (arg === "--") continue;

    // 无论前方是否出现过 `--`，都同时做选项内嵌路径检查与字面路径检查，避免带参选项消费 `--` 后偷渡 `--flag=/abs` 或 `-f/abs`。
    if (arg.startsWith("-") && arg.includes("=")) {
      const eqIdx = arg.indexOf("=");
      const val = arg.slice(eqIdx + 1);
      const err = validateCandidate(val, true);
      if (err) return err;
    }

    const gluedShortMatch = /^-[A-Za-z]+(\/.*|[A-Za-z]:[\\/].*|\\\\.*|\\.*|\.\.(?:[\\/].*)?|~.*)$/.exec(arg);
    if (gluedShortMatch) {
      const err = validateCandidate(gluedShortMatch[1], true);
      if (err) return err;
    }

    const gluedFlagPathMatch = /^-[A-Za-z]*?[fCo](.+)$/.exec(arg);
    if (gluedFlagPathMatch) {
      const err = validateCandidate(gluedFlagPathMatch[1], true);
      if (err) return err;
    }

    if (pathAcceptingFlags.has(arg) && i + 1 < values.length) {
      const nextVal = values[i + 1];
      const err = validateCandidate(nextVal, true);
      if (err) return err;
    }

    const err = validateCandidate(arg, false);
    if (err) return err;
  }

  return "";
}

export { isWindowsPath, hasWindowsPathSyntax, normalizePath, isAbsolutePath, isRootPath, isPathWithinCwd, checkCommandPaths };

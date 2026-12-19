export async function copyTextWithFallback(text, ctx) {
  if (typeof ctx?.ui?.copyText === "function") {
    try {
      const res = await ctx.ui.copyText(text);
      if (res && res.copied !== false) {
        return { ok: true, method: "host" };
      }
    } catch {
      // Fall through to sandbox clipboard/execCommand fallback.
    }
  }
  if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true, method: "clipboard" };
    } catch {
      // Fall through to execCommand in opaque sandbox iframe.
    }
  }
  const focused = document.activeElement;
  const selection = document.getSelection?.();
  const ranges = Array.from({ length: selection?.rangeCount ?? 0 }, (_, i) => selection.getRangeAt(i).cloneRange());
  const fieldSelection = typeof focused?.selectionStart === "number"
    ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection, focused.scrollLeft, focused.scrollTop] : null;
  const textarea = document.createElement("textarea");
  try {
    textarea.value = text;
    textarea.setAttribute("readonly", "readonly");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus({ preventScroll: true });
    textarea.select();
    if (typeof document.execCommand === "function" && document.execCommand("copy")) return { ok: true, method: "execCommand" };
  } catch {
    // Let the caller select the visible preview when copying is unavailable.
  } finally {
    textarea.remove();
    focused?.focus?.({ preventScroll: true });
    if (fieldSelection) {
      const [start, end, direction, x, y] = fieldSelection;
      focused.setSelectionRange(start, end, direction);
      focused.scrollLeft = x;
      focused.scrollTop = y;
    } else if (selection && ranges.length) {
      selection.removeAllRanges();
      for (const range of ranges) selection.addRange(range);
    }
  }

  return { ok: false, method: "none" };
}

export async function downloadMarkdownFile(filename, content, ctx) {
  if (typeof ctx?.ui?.exportTextFile !== "function") {
    return { ok: false, error: "当前宿主未提供受控文件导出能力" };
  }
  try {
    const res = await ctx.ui.exportTextFile({
      filename,
      content,
      mimeType: String(filename).toLowerCase().endsWith(".md") ? "text/markdown" : "text/plain",
    });
    if (res && res.exported === false) {
      return { ok: false, error: "宿主未确认文件导出成功" };
    }
    // The sandbox channel only reports that a download was initiated; without
    // an explicit saved-path / verified confirmation we cannot claim the file
    // landed on disk.
    const confirmedPath = typeof res?.confirmedPath === "string" && res.confirmedPath.trim()
      ? res.confirmedPath.trim()
      : (typeof res?.savedPath === "string" && res.savedPath.trim()
        ? res.savedPath.trim()
        : (typeof res?.path === "string" && res.path.trim() ? res.path.trim() : ""));
    const verifiedSaved = confirmedPath
      || res?.verified === true
      || res?.saved === true;
    return {
      ok: true,
      filename: res?.filename || filename,
      confirmedPath: verifiedSaved ? confirmedPath : "",
      downloadInitiated: !confirmedPath,
    };
  } catch (err) {
    return { ok: false, error: err?.message || String(err || "导出失败") };
  }
}

export function makeExportFilename(sessionTitle, extension = "md") {

  const d = new Date();
  const pad = v => String(v).padStart(2, "0");
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  const slug = String(sessionTitle || "session")
    .replace(/[\\/:*?"<>|\s]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 32) || "session";
  return `verification-ledger-${slug}-${stamp}.${extension}`;
}

export function makeCommandScriptFilename(sessionTitle, extension = "sh") {
  return makeExportFilename(sessionTitle, extension).replace("verification-ledger-", "selected-commands-");
}


import { redactContent, privacyStatus } from "../model/redact-rules.js";

const DEFAULT_TITLE = "KimiCode+ 会话摘录";

function visiblePathMasks(text) {
  return text.replace(/!?\[([^\]\r\n]*)\]\(\[PATH\]\)/g, (_, label) => `${label} [PATH]`);
}

export function prepareExport({ title = DEFAULT_TITLE, sessionId = "", messages = [], redactPaths = true, includeMeta = true, card = false } = {}, redactor) {
  const all = Array.isArray(messages) ? messages : [];
  const selected = card ? all.slice(0, 6) : all;
  const stats = { messageCount: selected.length, secretHits: 0, pathHits: 0, totalHits: 0, hostAvailable: typeof redactor?.text === "function" };
  const hits = [];
  function clean(input, label) {
    const result = redactContent(redactor, input, redactPaths);
    stats.secretHits += result.secretHits;
    stats.pathHits += result.pathHits;
    stats.hostAvailable &&= result.hostAvailable;
    if (result.secretHits || result.pathHits) hits.push({ label, secretHits: result.secretHits, pathHits: result.pathHits });
    return visiblePathMasks(result.text);
  }
  const safeTitle = clean(title || DEFAULT_TITLE, "导出标题");
  const safeSessionId = includeMeta && sessionId && !card ? clean(String(sessionId), "会话标识").slice(0, 24) : "";
  const items = selected.map((item, i) => {
    const role = item?.role === "user" ? "user" : "assistant";
    const label = `第 ${i + 1} 条${role === "user" ? "用户消息" : "助手消息"}`;
    return {
      role,
      sessionTitle: !card && !sessionId && item?.sessionTitle ? clean(item.sessionTitle, `${label}的会话标题`) : "",
      note: !card && item?.note ? clean(item.note, `${label}的备注`) : "",
      text: clean(item?.text ?? item?.excerpt ?? "", label),
    };
  });
  stats.totalHits = stats.secretHits + stats.pathHits;
  return { title: safeTitle, sessionId: safeSessionId, items, stats, hits, selectedCount: all.length };
}

export function buildRedactedMarkdown(options = {}, redactor) {
  const { includeMeta = true, exportedAt = new Date() } = options;
  const prepared = prepareExport(options, redactor);
  const lines = [`# ${prepared.title}`];
  if (includeMeta) {
    const dt = exportedAt instanceof Date ? exportedAt : new Date(exportedAt);
    const iso = Number.isNaN(dt.getTime()) ? "" : dt.toISOString().replace("T", " ").slice(0, 19);
    const parts = [];
    if (prepared.sessionId) parts.push(`会话 ID: \`${prepared.sessionId}\``);
    if (iso) parts.push(`导出时间: ${iso}`);
    parts.push("来源：KimiCode+ 会话摘录");
    lines.push(`> ${parts.join(" · ")}`);
  }
  lines.push("");
  prepared.items.forEach((item, i) => {
    const heading = `## ${i + 1}. ${item.role === "user" ? "用户" : "助手"}`;
    lines.push(heading + (item.sessionTitle ? `（${item.sessionTitle}）` : ""));
    if (item.note) lines.push(`> 备注：${item.note}`, "");
    lines.push(item.text || "（空内容）", "");
  });
  lines.push("---", `_${privacyStatus(prepared.stats)}_`);
  return { ...prepared, markdown: lines.join("\n") + "\n" };
}

export function createDownloads() {
  const activeObjectUrls = new Map();
  function revoke(url, doc) {
    try { (doc.defaultView?.URL || globalThis.URL)?.revokeObjectURL?.(url); } catch {}
  }
  return {
    download(doc, blob, filename, setTimeout) {
      const urlApi = doc.defaultView?.URL || globalThis.URL;
      if (!urlApi?.createObjectURL) return false;
      let url;
      let anchor;
      try {
        url = urlApi.createObjectURL(blob);
        activeObjectUrls.set(url, doc);
        anchor = doc.createElement("a");
        anchor.href = url;
        anchor.download = filename;
        anchor.rel = "noopener";
        anchor.style.display = "none";
        doc.body.appendChild(anchor);
        anchor.click();
        setTimeout(() => {
          if (activeObjectUrls.delete(url)) revoke(url, doc);
        }, 2500);
        return true;
      } catch {
        if (activeObjectUrls.delete(url)) revoke(url, doc);
        return false;
      } finally {
        anchor?.remove();
      }
    },
    dispose() {
      for (const [url, doc] of activeObjectUrls) revoke(url, doc);
      activeObjectUrls.clear();
    },
  };
}

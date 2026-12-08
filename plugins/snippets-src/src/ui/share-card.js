import { privacyStatus } from "../model/redact-rules.js";
import { prepareExport } from "../state/export.js";

function wrapCanvasText(ctx2d, text, maxWidth, maxLines = 14) {
  const paragraphs = String(text ?? "").split(/\r?\n/);
  const lines = [];
  for (const para of paragraphs) {
    if (!para) {
      if (lines.length < maxLines) lines.push("");
      continue;
    }
    let current = "";
    for (const ch of para.match(/\[PATH\]|\[REDACTED\]|[\s\S]/gu) || []) {
      const next = current + ch;
      if (ctx2d.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = ch;
        if (lines.length >= maxLines) {
          lines[lines.length - 1] = `${lines[lines.length - 1]}…`;
          return lines;
        }
      } else {
        current = next;
      }
    }
    if (current) {
      lines.push(current);
      if (lines.length >= maxLines) {
        lines[lines.length - 1] = `${lines[lines.length - 1]}…`;
        return lines;
      }
    }
  }
  return lines;
}

function drawRoundedRect(ctx2d, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx2d.beginPath();
  ctx2d.moveTo(x + radius, y);
  ctx2d.arcTo(x + w, y, x + w, y + h, radius);
  ctx2d.arcTo(x + w, y + h, x, y + h, radius);
  ctx2d.arcTo(x, y + h, x, y, radius);
  ctx2d.arcTo(x, y, x + w, y, radius);
  ctx2d.closePath();
}

export function renderShareCardToCanvas(canvas, { title, messages, scheme = "dark", redactPaths = true, prepared } = {}, redactor) {
  if (!canvas || typeof canvas.getContext !== "function") return false;
  const safe = prepared || prepareExport({ title, messages, redactPaths, card: true }, redactor);
  const dpr = Math.min(2, Math.max(1, Number(canvas.ownerDocument?.defaultView?.devicePixelRatio) || 2));
  const logicalW = 720;
  const padX = 36;
  const cardW = logicalW - padX * 2;
  const isLight = scheme === "light";

  const palette = isLight
    ? {
        bgStart: "#f7f9fc",
        bgEnd: "#edf2f8",
        surface: "#ffffff",
        border: "#dbe3ef",
        title: "#111827",
        muted: "#64748b",
        userBg: "#eff6ff",
        userBorder: "#bfdbfe",
        userBadge: "#1d4ed8",
        asstBg: "#f8fafc",
        asstBorder: "#e2e8f0",
        asstBadge: "#0f766e",
        body: "#1e293b",
        sealBg: "#fffbeb",
        sealText: "#92400e",
      }
    : {
        bgStart: "#0f141c",
        bgEnd: "#171f2c",
        surface: "#151c27",
        border: "#263244",
        title: "#f1f5f9",
        muted: "#94a3b8",
        userBg: "#17253d",
        userBorder: "#25406b",
        userBadge: "#60a5fa",
        asstBg: "#19222f",
        asstBorder: "#293548",
        asstBadge: "#34d399",
        body: "#e2e8f0",
        sealBg: "#312615",
        sealText: "#fcd34d",
      };

  const measureCtx = canvas.getContext("2d");
  if (!measureCtx) return false;
  measureCtx.font = "14px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";

  const previewItems = safe.items.map(item => {
    const clean = item.text;
    const lines = wrapCanvasText(measureCtx, clean, cardW - 56, 7);
    return {
      role: item?.role === "user" ? "user" : "assistant",
      lines: lines.length > 0 ? lines : ["（空内容）"],
    };
  });

  measureCtx.font = "600 20px -apple-system, BlinkMacSystemFont, sans-serif";
  const safeTitle = wrapCanvasText(measureCtx, safe.title, cardW - 24, 1)[0] || "KimiCode+ 对话摘录";
  const headerH = 92;
  const footerH = 72;
  const lineH = 22;
  let bodyH = 0;
  for (const item of previewItems) {
    bodyH += 36 + item.lines.length * lineH + 18;
  }
  if (previewItems.length === 0) bodyH = 90;
  const logicalH = Math.max(260, Math.min(1800, headerH + bodyH + footerH + 36));

  canvas.width = Math.round(logicalW * dpr);
  canvas.height = Math.round(logicalH * dpr);
  canvas.style.width = "100%";
  canvas.style.height = "auto";

  const ctx2d = canvas.getContext("2d");
  if (!ctx2d) return false;
  ctx2d.scale(dpr, dpr);

  const grad = ctx2d.createLinearGradient(0, 0, logicalW, logicalH);
  grad.addColorStop(0, palette.bgStart);
  grad.addColorStop(1, palette.bgEnd);
  ctx2d.fillStyle = grad;
  ctx2d.fillRect(0, 0, logicalW, logicalH);

  drawRoundedRect(ctx2d, 18, 18, logicalW - 36, logicalH - 36, 18);
  ctx2d.fillStyle = palette.surface;
  ctx2d.fill();
  ctx2d.strokeStyle = palette.border;
  ctx2d.lineWidth = 1;
  ctx2d.stroke();

  ctx2d.fillStyle = palette.title;
  ctx2d.font = "600 20px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
  ctx2d.fillText(safeTitle, padX, 58);

  const dateStr = new Date().toISOString().slice(0, 10);
  ctx2d.fillStyle = palette.muted;
  ctx2d.font = "12px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
  const moreNote = safe.selectedCount > 6 ? ` · 展示前 6 / 共 ${safe.selectedCount} 条` : ` · 共 ${safe.selectedCount} 条摘录`;
  ctx2d.fillText(`KimiCode+ 脱敏分享卡 · ${dateStr}${moreNote}`, padX, 82);

  let y = headerH + 16;
  if (previewItems.length === 0) {
    ctx2d.fillStyle = palette.muted;
    ctx2d.font = "14px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
    ctx2d.fillText("请先勾选至少一条消息或书签生成分享卡。", padX, y + 32);
  } else {
    for (const item of previewItems) {
      const boxH = 34 + item.lines.length * lineH + 10;
      const isUser = item.role === "user";
      drawRoundedRect(ctx2d, padX, y, cardW, boxH, 12);
      ctx2d.fillStyle = isUser ? palette.userBg : palette.asstBg;
      ctx2d.fill();
      ctx2d.strokeStyle = isUser ? palette.userBorder : palette.asstBorder;
      ctx2d.lineWidth = 1;
      ctx2d.stroke();

      ctx2d.fillStyle = isUser ? palette.userBadge : palette.asstBadge;
      ctx2d.font = "600 12px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
      ctx2d.fillText(isUser ? "USER" : "ASSISTANT", padX + 16, y + 22);

      ctx2d.fillStyle = palette.body;
      ctx2d.font = "14px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
      let ly = y + 44;
      for (const line of item.lines) {
        ctx2d.fillText(line, padX + 16, ly);
        ly += lineH;
      }
      y += boxH + 12;
    }
  }

  const footerY = logicalH - footerH;
  drawRoundedRect(ctx2d, padX, footerY, cardW, 48, 8);
  ctx2d.fillStyle = palette.sealBg;
  ctx2d.fill();
  ctx2d.fillStyle = palette.sealText;
  ctx2d.font = "500 12px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Segoe UI', sans-serif";
  wrapCanvasText(ctx2d, privacyStatus(safe.stats), cardW - 24, 2).forEach((line, i) => {
    ctx2d.fillText(line, padX + 12, footerY + 18 + i * 16);
  });
  return true;
}

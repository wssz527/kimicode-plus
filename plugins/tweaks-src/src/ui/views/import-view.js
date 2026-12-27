import {
  OFFICIAL_SKIN_ID,
  buildAiSkinPromptTemplate,
  decodeSkinShareCode,
  summarizeSkinExportAssets,
} from "../../model/skin-schema.js";
import { copyTextToClipboard, el } from "../../utils/dom.js";
import { formatBytes } from "../../utils/encoding.js";
import { createSkinThumb } from "../skin-thumb.js";

const SOURCE_LABELS = Object.freeze({
  "kimi-skin-v1": "KimiCode+ 分享码",
  "codex-theme-v1": "Codex 桌面主题",
  "vscode-theme": "VS Code 颜色主题",
  base24: "Base24 社区色板",
  base16: "Base16 社区色板",
  json: "KimiCode+ 皮肤 JSON",
  "palette-json": "简易色板 JSON",
});

export function createImportView({ doc, runtime, onBack, onToast, onShareSkin, onExportSkin, onDropFile }) {
  let parsedResult = null;
  let previewThumb = null;

  const backBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-ghost",
    text: "← 返回画廊",
    onClick: () => {
      runtime.setPreviewSkin(null);
      onBack();
    },
  });
  const head = el(doc, "div", { class: "ekds-subhead" },
    backBtn,
    el(doc, "strong", { class: "ekds-subhead__title", text: "导入与共创" }),
  );

  // 1) Universal Import Box
  const fileInput = el(doc, "input", {
    type: "file",
    accept: ".zip,.json,.yaml,.yml,.txt,image/png,image/jpeg,image/webp,image/gif",
    hidden: true,
    onChange: async () => {
      const file = fileInput.files?.[0];
      fileInput.value = "";
      if (file) await onDropFile(file);
    },
  });

  const pickFileBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "选择文件（ZIP / VS Code JSON / Base16 / 图片）",
    onClick: () => fileInput.click(),
  });

  const pasteArea = el(doc, "textarea", {
    class: "ekds-textarea",
    rows: 5,
    "data-ekdp-import-input": "1",
    placeholder: "直接粘贴任意格式：\n• kimi-skin-v1:... 分享码\n• codex-theme-v1:{...} Codex 主题\n• VS Code 颜色主题 JSON（含 colors 字段）\n• Base16 / Base24 JSON 或 YAML 色板",
    onInput: () => parseInputText(),
  });

  const formatBadge = el(doc, "span", { class: "ekds-pill", hidden: true });
  const parseMsg = el(doc, "div", { class: "ekds-parse-msg", hidden: true });
  const previewSlot = el(doc, "div", { class: "ekds-import-preview", hidden: true });
  const previewName = el(doc, "strong");
  const previewSub = el(doc, "small", { class: "ekds-muted" });

  const tryPreviewBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "试看效果",
    disabled: true,
    onClick: () => {
      if (!parsedResult?.ok) return;
      runtime.setPreviewSkin(parsedResult.skin);
      onToast(`正在预览「${parsedResult.skin.name}」，确认喜欢后点「导入并应用」`);
    },
  });

  const applyImportBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-primary ekds-btn-sm",
    "data-ekdp-import-apply": "1",
    text: "导入并应用",
    disabled: true,
    onClick: async () => {
      if (!parsedResult?.ok) return;
      try {
        const saved = await runtime.saveCustomSkin(parsedResult.skin, { activate: true, imported: true });
        pasteArea.value = "";
        parsedResult = null;
        resetParseUi();
        onToast(`已导入并启用「${saved.name}」`);
        onBack({ imported: true });
      } catch (err) {
        onToast(err?.message || "导入失败", true);
      }
    },
  });

  const importCard = el(doc, "section", { class: "ekds-panel-card" },
    el(doc, "div", { class: "ekds-panel-card__head" },
      el(doc, "strong", { text: "全能主题导入" }),
      formatBadge,
    ),
    el(doc, "p", { class: "ekds-muted", text: "粘贴分享码/主题文本，或直接把文件拖进整个面板，自动识别并补齐浅色/深色可读性。" }),
    pickFileBtn,
    fileInput,
    pasteArea,
    parseMsg,
    previewSlot,
    el(doc, "div", { class: "ekds-inline-btns" }, tryPreviewBtn, applyImportBtn),
  );

  // 2) AI Co-creation 3-step card
  const copyAiPromptBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "复制 AI 造皮指令",
    onClick: async () => {
      const ok = await copyTextToClipboard(buildAiSkinPromptTemplate());
      onToast(ok ? "已复制造皮指令！发给 AI 描述风格后，把结果粘贴到上方即可" : "复制失败，请检查剪贴板权限", !ok);
    },
  });

  const aiCard = el(doc, "section", { class: "ekds-panel-card" },
    el(doc, "strong", { text: "让 AI 帮我造皮（3 步）" }),
    el(doc, "ol", { class: "ekds-steps-ol" },
      el(doc, "li", { text: "点下方按钮复制造皮指令" }),
      el(doc, "li", { text: "发给 Kimi Code，描述你想要的氛围（如「京都雨夜书房」「红白机复古」）" }),
      el(doc, "li", { text: "把 AI 回复的 JSON 粘贴回上方输入框，一键预览并启用" }),
    ),
    copyAiPromptBtn,
  );

  // 3) Export active skin
  const copyShareBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "复制当前皮肤分享码",
    onClick: () => {
      const skin = runtime.getSnapshot().effectiveSkin;
      if (skin.id === OFFICIAL_SKIN_ID) {
        onToast("当前是官方原版，切换任意皮肤后即可分享");
        return;
      }
      onShareSkin(skin);
    },
  });
  const exportSummary = el(doc, "small", {
    class: "ekds-muted",
    text: "本次 ZIP 仅打包当前启用的素材；已关闭或未启用的素材不会导出。",
  });
  const exportZipBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "导出完整皮肤包 (.zip)",
    onClick: async () => {
      const skin = runtime.getSnapshot().effectiveSkin;
      if (skin.id === OFFICIAL_SKIN_ID) {
        onToast("当前是官方原版，切换任意皮肤后即可导出");
        return;
      }
      const info = summarizeSkinExportAssets(skin);
      exportSummary.textContent = info.summaryText;
      if (info.missingLabels.length > 0) {
        onToast(`无法导出：已开启的${info.missingLabels.join("、")}素材缺失，请重新上传或关闭后再试`, true);
        return;
      }
      try {
        await onExportSkin(skin);
      } catch (err) {
        onToast(err?.message || "导出失败", true);
      }
    },
  });
  const exportCard = el(doc, "section", { class: "ekds-panel-card" },
    el(doc, "strong", { text: "分享与导出当前皮肤" }),
    el(doc, "p", { class: "ekds-muted", text: "分享码仅含配色与参数，不含本地标识、文件名和图片/声音；ZIP 仅打包实际启用的素材。" }),
    exportSummary,
    el(doc, "div", { class: "ekds-inline-btns" }, copyShareBtn, exportZipBtn),
  );

  // 4) Compact maintenance & plain-Chinese page adaptation check
  const quotaText = el(doc, "small", { class: "ekds-muted", text: "已用素材空间：0 B" });
  const cleanupBtn = el(doc, "button", {
    type: "button",
    class: "ekds-mini-btn",
    text: "清理闲置素材",
    onClick: async () => {
      try {
        const out = await runtime.cleanupOrphans();
        if (out?.skipped) {
          onToast(out.reason || "皮肤配置暂未读取完整，已跳过清理，请稍后重试");
        } else {
          onToast(out.deletedCount > 0 ? `已清理 ${out.deletedCount} 个闲置素材，释放 ${formatBytes(out.reclaimedBytes)}` : "没有需要清理的闲置素材");
        }
      } catch (error) {
        onToast(`清理未完成：${error?.message || error}`);
      }
    },
  });
  const healthSummary = el(doc, "small", { class: "ekds-muted", text: "正在检测页面适配…" });
  const healthTags = el(doc, "div", { class: "ekds-health-tags" });

  const maintDetails = el(doc, "details", { class: "ekds-step" },
    el(doc, "summary", { class: "ekds-step__sum", text: "素材管理与界面适配体检" }),
    el(doc, "div", { class: "ekds-step__body" },
      el(doc, "div", { class: "ekds-field-row" }, quotaText, cleanupBtn),
      healthSummary,
      healthTags,
    ),
  );

  const root = el(doc, "div", { class: "ekds-view ekds-import-view", "data-ekdp-view": "import", hidden: true },
    head,
    importCard,
    aiCard,
    exportCard,
    maintDetails,
  );

  function resetParseUi() {
    formatBadge.hidden = true;
    parseMsg.hidden = true;
    previewSlot.hidden = true;
    tryPreviewBtn.disabled = true;
    applyImportBtn.disabled = true;
  }

  function parseInputText() {
    const raw = pasteArea.value.trim();
    if (!raw) {
      parsedResult = null;
      resetParseUi();
      return;
    }
    const res = decodeSkinShareCode(raw);
    parsedResult = res;
    if (!res.ok) {
      formatBadge.hidden = true;
      previewSlot.hidden = true;
      tryPreviewBtn.disabled = true;
      applyImportBtn.disabled = true;
      parseMsg.className = "ekds-parse-msg is-error";
      parseMsg.textContent = res.error;
      parseMsg.hidden = false;
      return;
    }
    const scheme = runtime.getSnapshot().scheme;
    formatBadge.textContent = `已识别：${SOURCE_LABELS[res.source] || res.source}`;
    formatBadge.hidden = false;
    parseMsg.hidden = true;
    if (!previewThumb) {
      previewThumb = createSkinThumb(doc, res.skin, scheme);
      previewSlot.append(previewThumb.el, el(doc, "div", { class: "ekds-import-preview__meta" }, previewName, previewSub));
    } else {
      previewThumb.update(res.skin, scheme);
    }
    previewName.textContent = res.skin.name;
    previewSub.textContent = res.skin.subtitle || "已自动校验并补齐双色可读性";
    previewSlot.hidden = false;
    tryPreviewBtn.disabled = false;
    applyImportBtn.disabled = false;
  }

  function loadTextForImport(text) {
    pasteArea.value = String(text || "");
    parseInputText();
  }

  function sync(snap) {
    const q = snap.blobQuota || { totalBytes: 0, quotaBytes: 32 * 1024 * 1024, count: 0 };
    quotaText.textContent = `素材占用：${formatBytes(q.totalBytes)} / ${formatBytes(q.quotaBytes)}（${q.count} 个文件）`;
    exportSummary.textContent = summarizeSkinExportAssets(snap.effectiveSkin).summaryText;

    const regions = snap.anchorReport?.regions || [];
    const matchedCount = regions.filter((r) => r.matched).length;
    healthSummary.textContent = regions.length > 0
      ? `当前页面适配：${matchedCount} / ${regions.length} 个主要区域已正常识别`
      : "当前使用官方原版，切至任意皮肤后自动启用界面适配";

    if (healthTags.children.length !== regions.length) {
      healthTags.replaceChildren();
      for (const r of regions) {
        healthTags.append(el(doc, "span", {
          class: "ekds-health-tag" + (r.matched ? " is-ok" : ""),
          text: `${r.label}${r.matched ? " ✓" : " · 待进入"}`,
        }));
      }
    } else {
      for (let i = 0; i < regions.length; i += 1) {
        const r = regions[i];
        const node = healthTags.children[i];
        node.className = "ekds-health-tag" + (r.matched ? " is-ok" : "");
        node.textContent = `${r.label}${r.matched ? " ✓" : " · 待进入"}`;
      }
    }
  }

  return { el: root, sync, loadTextForImport };
}

import studioCss from "../styles/studio.css";
import { OFFICIAL_SKIN_ID, encodeSkinShareCode } from "../model/skin-schema.js";
import { buildSkinFromExtractedColors, extractPaletteFromImageFile } from "../services/image-palette.js";
import { copyTextToClipboard, el, triggerFileDownload } from "../utils/dom.js";
import { createGalleryView } from "./views/gallery-view.js";
import { createImportView } from "./views/import-view.js";
import { createLayoutView } from "./views/layout-view.js";
import { createStudioView } from "./views/studio-view.js";

const IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;

export function createStudioPanelRenderer(runtime) {
  return function renderStudioPanel(element) {
    const doc = element.ownerDocument || globalThis.document;
    if (!doc) return () => {};

    let currentView = "gallery";
    let toastTimer = null;
    let disposed = false;

    const styleEl = el(doc, "style", { text: studioCss });

    // Compact top header: active color dot + name + always-visible safe reset button
    const activeDot = el(doc, "span", { class: "ekds-header__dot" });
    const activeName = el(doc, "strong", { class: "ekds-header__name", text: "官方原版" });
    const previewTag = el(doc, "span", { class: "ekds-pill is-info", text: "预览中", hidden: true });
    const restoreSwitcherBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-ghost ekds-btn-sm",
      "data-ekdp-restore-switcher": "1",
      title: "重新显示右上角悬浮换肤钮",
      text: "显示悬浮钮",
      hidden: true,
      onClick: async () => {
        const isOfficial = runtime.getSnapshot().effectiveSkin?.id === OFFICIAL_SKIN_ID;
        await runtime.updatePreferences({ quickSwitcherMode: isOfficial ? "always" : "auto" });
        showToast("已重新显示右上角快捷换肤钮");
      },
    });
    const safeResetBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-ghost ekds-btn-sm",
      "data-ekdp-skin-safe-reset": "1",
      text: "恢复官方",
      onClick: async () => {
        await runtime.resetToOfficial();
        showToast("已恢复官方原版外观");
      },
    });
    const header = el(doc, "header", { class: "ekds-header" },
      el(doc, "div", { class: "ekds-header__info" }, activeDot, activeName, previewTag),
      el(doc, "div", { class: "ekds-header__actions" }, restoreSwitcherBtn, safeResetBtn),
    );

    const toastEl = el(doc, "div", { class: "ekds-toast", role: "status", hidden: true });
    const dropOverlay = el(doc, "div", { class: "ekds-drop-overlay", hidden: true },
      el(doc, "div", { class: "ekds-drop-overlay__box" },
        el(doc, "strong", { text: "松手立即导入或一图生皮" }),
        el(doc, "small", { text: "支持图片（自动取色生成壁纸皮肤）、.kimi-skin.zip、VS Code / Base16 JSON" }),
      ),
    );

    const photoInput = el(doc, "input", {
      type: "file",
      accept: "image/png,image/jpeg,image/webp,image/gif",
      hidden: true,
      onChange: async () => {
        const file = photoInput.files?.[0];
        photoInput.value = "";
        if (file) await handleOnePhotoFile(file);
      },
    });

    function showToast(message, isError = false) {
      if (disposed) return;
      if (toastTimer) clearTimeout(toastTimer);
      toastEl.textContent = String(message || "");
      toastEl.className = "ekds-toast" + (isError ? " is-error" : "");
      toastEl.hidden = false;
      toastTimer = setTimeout(() => {
        toastTimer = null;
        if (!disposed) toastEl.hidden = true;
      }, 3200);
    }

    async function handleShareSkin(skin) {
      const code = encodeSkinShareCode(skin);
      const ok = await copyTextToClipboard(code);
      showToast(ok ? `已复制「${skin.name}」分享码，直接发给朋友粘贴导入即可` : "复制分享码失败", !ok);
    }

    async function handleExportSkin(skin) {
      try {
        const exported = await runtime.exportSkinZip(skin);
        const ok = triggerFileDownload(exported.bytes, exported.filename, "application/zip");
        showToast(ok ? `已导出 ${exported.filename}（含 ${exported.fileCount} 个文件）` : "当前环境不支持下载文件", !ok);
      } catch (err) {
        showToast(err?.message || "导出皮肤包失败", true);
      }
    }

    async function handleOnePhotoFile(file) {
      try {
        showToast("正在从图片提取主色并生成皮肤…");
        const extracted = await extractPaletteFromImageFile(file);
        let blobId = "";
        let assetName = file.name;
        if (runtime.hasBlobApi()) {
          const uploaded = await runtime.uploadAsset(file, "image", "skins/wallpapers");
          blobId = uploaded.meta.id;
          assetName = uploaded.assetName;
        }
        const generated = buildSkinFromExtractedColors({
          name: file.name,
          blobId,
          assetName,
          extracted,
        });
        if (!blobId) {
          generated.wallpaper.mode = "none";
          generated.subtitle = `由图片自动提取配色生成（${extracted.scheme === "light" ? "浅色" : "深色"}基调）`;
        }
        const saved = await runtime.saveCustomSkin(generated, { activate: true });
        switchView("gallery");
        showToast(`已生成并启用「${saved.name}」`);
      } catch (err) {
        showToast(err?.message || "一图生皮失败", true);
      }
    }

    async function handleDroppedFile(file) {
      if (!file) return;
      const name = String(file.name || "");
      const type = String(file.type || "").toLowerCase();
      if (type.startsWith("image/") || IMAGE_RE.test(name)) {
        await handleOnePhotoFile(file);
        return;
      }
      if (/\.zip$/i.test(name) || type.includes("zip")) {
        try {
          const imported = await runtime.importSkinZip(file);
          switchView("gallery");
          showToast(`已导入皮肤包「${imported.skin.name}」（含 ${imported.importedMediaCount} 个素材）`);
        } catch (err) {
          showToast(err?.message || "导入 ZIP 皮肤包失败", true);
        }
        return;
      }
      try {
        const text = typeof file.text === "function" ? await file.text() : "";
        switchView("import");
        importView.loadTextForImport(text);
        showToast(`已读取「${name}」，确认预览后点「导入并应用」`);
      } catch (err) {
        showToast(err?.message || "读取主题文件失败", true);
      }
    }

    const galleryView = createGalleryView({
      doc,
      runtime,
      onNavigate: (view, payload) => switchView(view, payload),
      onShareSkin: (skin) => void handleShareSkin(skin),
      onExportSkin: (skin) => void handleExportSkin(skin),
      onPickPhoto: () => photoInput.click(),
    });

    const studioView = createStudioView({
      doc,
      runtime,
      onBack: () => switchView("gallery"),
      onToast: showToast,
    });

    const importView = createImportView({
      doc,
      runtime,
      onBack: () => switchView("gallery"),
      onToast: showToast,
      onShareSkin: (skin) => void handleShareSkin(skin),
      onExportSkin: (skin) => void handleExportSkin(skin),
      onDropFile: handleDroppedFile,
    });

    const layoutView = createLayoutView({
      doc,
      runtime,
      onBack: () => switchView("gallery"),
    });

    const views = {
      gallery: galleryView,
      studio: studioView,
      import: importView,
      layout: layoutView,
    };

    function switchView(nextView, payload = {}) {
      const target = views[nextView] ? nextView : "gallery";
      if (currentView === "studio" && target !== "studio") {
        runtime.setPreviewSkin(null);
      }
      currentView = target;
      for (const [key, view] of Object.entries(views)) {
        view.el.hidden = key !== target;
      }
      if (target === "studio") {
        const snap = runtime.getSnapshot();
        studioView.openForSkin(payload.skin || snap.effectiveSkin, { mode: payload.mode || "edit" });
      } else if (target === "import") {
        void runtime.refreshDiagnostics();
      }
      sync();
    }

    function sync() {
      if (disposed) return;
      const requested = runtime.consumeRequestedTab?.();
      if (requested && views[requested] && requested !== currentView) {
        switchView(requested);
        return;
      }
      const snap = runtime.getSnapshot();
      const eff = snap.effectiveSkin;
      const scheme = snap.effectiveScheme || (snap.scheme === "dark" ? "dark" : "light");
      if (root.dataset.ekdpScheme !== scheme) root.dataset.ekdpScheme = scheme;

      const accent = eff?.palette?.[scheme]?.accent || "#1783ff";
      activeDot.style.background = accent;
      if (activeName.textContent !== (eff?.name || "官方原版")) {
        activeName.textContent = eff?.name || "官方原版";
      }
      previewTag.hidden = !snap.isPreview;
      restoreSwitcherBtn.hidden = snap.preferences?.quickSwitcherMode !== "hidden";
      safeResetBtn.classList.toggle("is-dim", eff?.id === OFFICIAL_SKIN_ID && !snap.isPreview);

      galleryView.sync(snap);
      if (currentView === "import") importView.sync(snap);
      if (currentView === "layout") layoutView.sync(snap);
    }

    const bodyWrap = el(doc, "div", { class: "ekds-main" },
      galleryView.el,
      studioView.el,
      importView.el,
      layoutView.el,
    );

    const root = el(doc, "div", { class: "ekds-root", "data-ekdp-skin-studio": "1", "data-ekdp-managed": "1" },
      styleEl,
      header,
      toastEl,
      bodyWrap,
      dropOverlay,
      photoInput,
    );

    // Whole-panel Drag & Drop support
    let dragDepth = 0;
    const onDragEnter = (e) => {
      e.preventDefault?.();
      dragDepth += 1;
      dropOverlay.hidden = false;
    };
    const onDragOver = (e) => {
      e.preventDefault?.();
    };
    const onDragLeave = (e) => {
      e.preventDefault?.();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay.hidden = true;
    };
    const onDrop = (e) => {
      e.preventDefault?.();
      dragDepth = 0;
      dropOverlay.hidden = true;
      const file = e.dataTransfer?.files?.[0];
      if (file) void handleDroppedFile(file);
    };

    root.addEventListener("dragenter", onDragEnter);
    root.addEventListener("dragover", onDragOver);
    root.addEventListener("dragleave", onDragLeave);
    root.addEventListener("drop", onDrop);

    element.replaceChildren(root);
    const unsubscribe = runtime.subscribe(sync);
    sync();

    return () => {
      disposed = true;
      if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
      unsubscribe();
      root.removeEventListener("dragenter", onDragEnter);
      root.removeEventListener("dragover", onDragOver);
      root.removeEventListener("dragleave", onDragLeave);
      root.removeEventListener("drop", onDrop);
      runtime.setPreviewSkin(null);
      root.remove();
    };
  };
}

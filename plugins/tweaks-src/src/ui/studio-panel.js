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
    let galleryScrollTop = 0;
    let pendingStudioPayload = null;
    let dragDepth = 0;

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
        try {
          const res = await runtime.resetToOfficial();
          if (disposed) return;
          if (res && typeof res === "object" && res.ok === false) {
            syncDraftBanner();
            showToast(`已临时恢复官方外观，未能保存${res.error ? `（${res.error}）` : ""}`, true);
            return;
          }
          clearPendingStudioPrompt();
          if (currentView === "studio") {
            switchView("gallery");
          } else {
            runtime.setPreviewSkin(null);
            sync();
          }
          const hasDraft = Boolean(readDraftSafe());
          showToast(hasDraft ? "已恢复官方原版外观；编辑草稿已保留" : "已恢复官方原版外观");
        } catch (err) {
          if (disposed) return;
          showToast(err?.message || "恢复官方原版外观失败", true);
        }
      },
    });
    const header = el(doc, "header", { class: "ekds-header" },
      el(doc, "div", { class: "ekds-header__info" }, activeDot, activeName, previewTag),
      el(doc, "div", { class: "ekds-header__actions" }, restoreSwitcherBtn, safeResetBtn),
    );

    // Inline confirmation bar to avoid silently overwriting an unsaved draft
    const draftConfirmText = el(doc, "div", { class: "ekds-onboarding__text" });
    const draftConfirmResumeBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-primary ekds-btn-sm",
      text: "继续编辑草稿",
      onClick: () => {
        clearPendingStudioPrompt();
        switchView("studio", { resume: true });
      },
    });
    const draftConfirmOverwriteBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-sm",
      text: "覆盖并继续",
      onClick: () => {
        const pending = pendingStudioPayload || {};
        clearPendingStudioPrompt();
        runtime.writeDraft(null);
        openStudioConfirmed(pending);
      },
    });
    const draftConfirmCancelBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-ghost ekds-btn-sm",
      text: "取消",
      onClick: () => clearPendingStudioPrompt(),
    });
    const draftConfirmBar = el(doc, "div", {
      class: "ekds-onboarding",
      "data-ekdp-draft-confirm": "1",
      role: "alertdialog",
      hidden: true,
    },
      draftConfirmText,
      el(doc, "div", { class: "ekds-inline-btns" }, draftConfirmResumeBtn, draftConfirmOverwriteBtn, draftConfirmCancelBtn),
    );

    // Persistent gallery banner shown whenever an unsaved studio draft exists
    const draftBannerMsg = el(doc, "div", { class: "ekds-onboarding__text", text: "有未保存的编辑草稿，可继续编辑或丢弃。" });
    const resumeDraftBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-primary ekds-btn-sm",
      "data-ekdp-resume-draft": "1",
      text: "继续编辑",
      onClick: () => {
        clearPendingStudioPrompt();
        switchView("studio", { resume: true });
      },
    });
    const discardDraftBtn = el(doc, "button", {
      type: "button",
      class: "ekds-btn ekds-btn-ghost ekds-btn-sm",
      "data-ekdp-discard-draft": "1",
      text: "丢弃草稿",
      onClick: () => {
        if (typeof runtime.writeDraft === "function") {
          try {
            runtime.writeDraft(null);
          } catch (err) {
            showToast(err?.message || "丢弃草稿失败", true);
            return;
          }
        }
        clearPendingStudioPrompt();
        syncDraftBanner();
        showToast("已丢弃未保存的草稿");
      },
    });
    const draftBanner = el(doc, "div", {
      class: "ekds-onboarding",
      "data-ekdp-draft-banner": "1",
      hidden: true,
    },
      draftBannerMsg,
      el(doc, "div", { class: "ekds-inline-btns" }, resumeDraftBtn, discardDraftBtn),
    );

    const toastEl = el(doc, "div", { class: "ekds-toast", role: "status", hidden: true });
    const dropOverlayTitle = el(doc, "strong", { text: "松手立即导入或一图生皮" });
    const dropOverlayDesc = el(doc, "small", { text: "支持图片（自动取色生成壁纸皮肤）、.kimi-skin.zip、VS Code / Base16 JSON" });
    const dropOverlay = el(doc, "div", { class: "ekds-drop-overlay", hidden: true },
      el(doc, "div", { class: "ekds-drop-overlay__box" }, dropOverlayTitle, dropOverlayDesc),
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

    function getDraftName(draft) {
      if (!draft || typeof draft !== "object") return "";
      return String(draft.name || draft.skin?.name || draft.draft?.name || "").trim();
    }

    function readDraftSafe() {
      if (typeof runtime.readDraft !== "function") return null;
      try {
        const draft = runtime.readDraft();
        return draft && typeof draft === "object" ? draft : null;
      } catch {
        return null;
      }
    }

    function clearPendingStudioPrompt() {
      pendingStudioPayload = null;
      draftConfirmBar.hidden = true;
    }

    function promptOverwriteDraft(payload, draft) {
      pendingStudioPayload = payload;
      const name = getDraftName(draft);
      const actionLabel = payload.mode === "create" ? "新建皮肤" : "编辑其他皮肤";
      draftConfirmText.textContent = name
        ? `当前有未保存的编辑草稿「${name}」，${actionLabel}会覆盖该草稿。`
        : `当前有未保存的编辑草稿，${actionLabel}会覆盖该草稿。`;
      draftConfirmBar.hidden = false;
    }

    function syncDraftBanner() {
      if (disposed) return;
      const draft = readDraftSafe();
      const hasDraft = Boolean(draft);
      draftBanner.hidden = !hasDraft;
      if (!hasDraft) {
        clearPendingStudioPrompt();
        return;
      }
      const name = getDraftName(draft);
      const nextText = name
        ? `有未保存的编辑草稿「${name}」，可继续编辑或丢弃。`
        : "有未保存的编辑草稿，可继续编辑或丢弃。";
      if (draftBannerMsg.textContent !== nextText) {
        draftBannerMsg.textContent = nextText;
      }
    }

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
      if (disposed) return;
      showToast(ok ? `已复制「${skin.name}」分享码，直接发给朋友粘贴导入即可` : "复制分享码失败", !ok);
    }

    async function handleExportSkin(skin) {
      try {
        const exported = await runtime.exportSkinZip(skin);
        if (disposed) return;
        const ok = triggerFileDownload(exported.bytes, exported.filename, "application/zip");
        showToast(ok ? `已导出 ${exported.filename}（含 ${exported.fileCount} 个文件）` : "当前环境不支持下载文件", !ok);
      } catch (err) {
        if (disposed) return;
        showToast(err?.message || "导出皮肤包失败", true);
      }
    }

    async function handleOnePhotoFile(file) {
      try {
        showToast("正在从图片提取主色并生成皮肤…");
        const extracted = await extractPaletteFromImageFile(file);
        if (disposed) return;
        let blobId = "";
        let assetName = file.name;
        if (runtime.hasBlobApi()) {
          const uploaded = await runtime.uploadAsset(file, "image", "skins/wallpapers");
          if (disposed) return;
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
        const saved = await runtime.saveCustomSkin(generated, { activate: true, createOnly: true });
        if (disposed) return;
        switchView("gallery", { revealActive: true });
        showToast(`已生成并启用「${saved.name}」`);
      } catch (err) {
        if (disposed) return;
        showToast(err?.message || "一图生皮失败", true);
      }
    }

    async function handleDroppedFile(file) {
      if (!file || disposed) return;
      const name = String(file.name || "");
      const type = String(file.type || "").toLowerCase();
      if (type.startsWith("image/") || IMAGE_RE.test(name)) {
        if (currentView === "studio") {
          if (typeof studioView.replaceWallpaper !== "function") {
            showToast("当前编辑器不支持拖入替换壁纸", true);
            return;
          }
          try {
            await studioView.replaceWallpaper(file);
            if (!disposed) syncDraftBanner();
          } catch (err) {
            if (!disposed) showToast(err?.message || "替换壁纸失败", true);
          }
          return;
        }
        await handleOnePhotoFile(file);
        return;
      }
      const wasInStudio = currentView === "studio";
      if (/\.zip$/i.test(name) || type.includes("zip")) {
        try {
          const imported = await runtime.importSkinZip(file);
          if (disposed) return;
          switchView("gallery", { revealActive: true });
          const draftNote = wasInStudio && readDraftSafe() ? "；编辑草稿已保留，点「继续编辑」可找回" : "";
          showToast(`已导入皮肤包「${imported.skin.name}」（含 ${imported.importedMediaCount} 个素材）${draftNote}`);
        } catch (err) {
          if (disposed) return;
          showToast(err?.message || "导入 ZIP 皮肤包失败", true);
        }
        return;
      }
      try {
        const text = typeof file.text === "function" ? await file.text() : "";
        if (disposed) return;
        switchView("import");
        importView.loadTextForImport(text);
        const draftNote = wasInStudio && readDraftSafe() ? "；编辑草稿已保留，回画廊可继续编辑" : "";
        showToast(`已读取「${name}」，确认预览后点「导入并应用」${draftNote}`);
      } catch (err) {
        if (disposed) return;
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
      onToast: showToast,
    });

    const studioView = createStudioView({
      doc,
      runtime,
      onBack: (info) => switchView("gallery", { revealActive: Boolean(info?.saved) }),
      onToast: showToast,
    });

    const importView = createImportView({
      doc,
      runtime,
      onBack: (info) => switchView("gallery", { revealActive: Boolean(info?.imported) }),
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

    if (typeof galleryView.el.prepend === "function") {
      galleryView.el.prepend(draftBanner);
    } else if (typeof galleryView.el.insertBefore === "function") {
      galleryView.el.insertBefore(draftBanner, galleryView.el.firstChild || null);
    } else {
      galleryView.el.append(draftBanner);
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
      draftConfirmBar,
      toastEl,
      bodyWrap,
      dropOverlay,
      photoInput,
    );

    function resetViewScroll(viewEl) {
      bodyWrap.scrollTop = 0;
      if (viewEl) {
        viewEl.scrollTop = 0;
        const inner = viewEl.querySelector?.(".ekds-studio-body");
        if (inner) inner.scrollTop = 0;
      }
    }

    function enterView(target) {
      const prevView = currentView;
      if (prevView === "gallery" && target !== "gallery") {
        galleryScrollTop = bodyWrap.scrollTop || 0;
      }
      if (prevView === "studio" && target !== "studio") {
        studioView.suspend();
        runtime.setPreviewSkin(null);
      }
      currentView = target;
      for (const [key, view] of Object.entries(views)) {
        view.el.hidden = key !== target;
      }
      return prevView;
    }

    function openStudioConfirmed(payload = {}) {
      enterView("studio");
      resetViewScroll(studioView.el);
      const snap = runtime.getSnapshot();
      studioView.openForSkin(payload.skin || snap.effectiveSkin, { mode: payload.mode || "edit" });
      sync();
    }

    function switchView(nextView, payload = {}) {
      if (disposed) return;
      const target = views[nextView] ? nextView : "gallery";
      if (target === "studio") {
        if (payload.resume) {
          if (typeof studioView.resumeDraft !== "function" || !readDraftSafe()) {
            syncDraftBanner();
            showToast("没有可恢复的编辑草稿");
            return;
          }
          clearPendingStudioPrompt();
          const prevGalleryScroll = galleryScrollTop;
          const prevView = enterView("studio");
          resetViewScroll(studioView.el);
          const resumed = studioView.resumeDraft();
          if (resumed === false) {
            currentView = prevView;
            for (const [key, view] of Object.entries(views)) {
              view.el.hidden = key !== prevView;
            }
            if (prevView === "gallery") {
              galleryScrollTop = prevGalleryScroll;
              bodyWrap.scrollTop = galleryScrollTop;
            }
            syncDraftBanner();
            showToast("没有可恢复的编辑草稿");
            return;
          }
          sync();
          return;
        }
        const existingDraft = readDraftSafe();
        if (existingDraft && !payload.forceOverwrite) {
          promptOverwriteDraft(payload, existingDraft);
          return;
        }
        clearPendingStudioPrompt();
        openStudioConfirmed(payload);
        return;
      }

      clearPendingStudioPrompt();
      const prevView = enterView(target);
      if (target === "import") {
        resetViewScroll(importView.el);
        void runtime.refreshDiagnostics();
      } else if (target === "layout") {
        resetViewScroll(layoutView.el);
      }
      sync();
      if (target === "gallery" && currentView === "gallery") {
        if (payload.revealActive) {
          galleryScrollTop = 0;
          galleryView.revealActive?.();
        } else if (prevView !== "gallery") {
          bodyWrap.scrollTop = galleryScrollTop;
        }
      }
    }

    function sync() {
      if (disposed) return;
      const requested = runtime.consumeRequestedTab?.();
      if (requested && views[requested] && requested !== currentView) {
        if (requested === "studio" && readDraftSafe()) {
          switchView("studio", { resume: true });
        } else {
          switchView(requested);
        }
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
      syncDraftBanner();
      if (currentView === "import") importView.sync(snap);
      if (currentView === "layout") layoutView.sync(snap);
    }

    // Whole-panel Drag & Drop support
    const onDragEnter = (e) => {
      e.preventDefault?.();
      dragDepth += 1;
      if (currentView === "studio") {
        dropOverlayTitle.textContent = "松手替换当前壁纸或导入主题";
        dropOverlayDesc.textContent = "图片将直接替换当前壁纸并保留编辑草稿；ZIP / JSON / Base16 将切换导入并保留草稿";
      } else {
        dropOverlayTitle.textContent = "松手立即导入或一图生皮";
        dropOverlayDesc.textContent = "支持图片（自动取色生成壁纸皮肤）、.kimi-skin.zip、VS Code / Base16 JSON";
      }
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
      studioView.suspend();
      galleryView.dispose();
      if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
      clearPendingStudioPrompt();
      galleryScrollTop = 0;
      dragDepth = 0;
      dropOverlay.hidden = true;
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

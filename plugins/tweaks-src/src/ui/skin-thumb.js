import { el } from "../utils/dom.js";

export const PROCEDURAL_THUMB_BG = Object.freeze({
  "aurora-glass": "radial-gradient(circle at 20% 25%, rgba(59,130,246,.34), transparent 62%), radial-gradient(circle at 82% 72%, rgba(168,85,247,.28), transparent 60%)",
  "sakura-dusk": "radial-gradient(circle at 78% 22%, rgba(244,114,182,.36), transparent 60%), radial-gradient(circle at 20% 80%, rgba(251,146,60,.24), transparent 60%)",
  "cyber-grid": "radial-gradient(circle at 78% 22%, rgba(20,184,166,.32), transparent 60%), repeating-linear-gradient(90deg, rgba(45,212,191,.1) 0 1px, transparent 1px 10px)",
  "warm-paper": "radial-gradient(circle at 84% 16%, rgba(196,93,59,.14), transparent 64%)",
  "retro-blue": "linear-gradient(180deg, #b8dafc 0%, #eaf4ff 48%, #ddecfc 100%)",
});

export function resolvePreviewScheme(skin, hostScheme) {
  if (skin?.appearance === "light") return "light";
  if (skin?.appearance === "dark") return "dark";
  return hostScheme === "dark" ? "dark" : "light";
}

// Persistent miniature preview widget: updates in O(1) via inline styles with zero DOM recreation
export function createSkinThumb(doc, skin, hostScheme, options = null) {
  const getThumbnail = typeof options?.getThumbnail === "function"
    ? (blobId) => options.getThumbnail(blobId)
    : null;
  const SCRIM_BG = "linear-gradient(180deg, rgba(0,0,0,.04), rgba(0,0,0,.18))";

  const sideBar = el(doc, "div", { class: "ekds-thumb__side" },
    el(doc, "span", { class: "ekds-thumb__bar is-accent" }),
    el(doc, "span", { class: "ekds-thumb__bar" }),
    el(doc, "span", { class: "ekds-thumb__bar is-short" }),
  );
  const sideAccentBar = sideBar.children[0];
  const sideLine1 = sideBar.children[1];
  const sideLine2 = sideBar.children[2];

  const headerDot = el(doc, "span", { class: "ekds-thumb__dot" });
  const headerBar = el(doc, "div", { class: "ekds-thumb__head" }, headerDot, el(doc, "span", { class: "ekds-thumb__head-line" }));
  const userBubble = el(doc, "div", { class: "ekds-thumb__ubub" });
  const aiLine1 = el(doc, "span", { class: "ekds-thumb__line" });
  const aiLine2 = el(doc, "span", { class: "ekds-thumb__line is-code" });
  const aiCard = el(doc, "div", { class: "ekds-thumb__amsg" }, aiLine1, aiLine2);
  const composerSend = el(doc, "span", { class: "ekds-thumb__send" });
  const composer = el(doc, "div", { class: "ekds-thumb__composer" }, composerSend);
  const stage = el(doc, "div", { class: "ekds-thumb__stage" }, headerBar, userBubble, aiCard, composer);
  const thumbImg = el(doc, "img", {
    class: "ekds-thumb__img",
    alt: "",
    "aria-hidden": "true",
    decoding: "async",
    loading: "lazy",
    hidden: true,
  });
  const overlay = el(doc, "div", { class: "ekds-thumb__glow", "aria-hidden": "true" });
  const root = el(doc, "div", { class: "ekds-thumb", "aria-hidden": "true" }, thumbImg, overlay, sideBar, stage);

  let disposed = false;
  let lastSig = "";
  let lastFallbackBg = "none";
  let reqSeq = 0;
  let activeBlobId = "";
  let pendingBlobId = "";
  let loadedBlobId = "";
  let loadedUrl = "";
  let failedBlobId = "";

  function clearThumbImg() {
    thumbImg.hidden = true;
    thumbImg.removeAttribute?.("src");
  }

  function onImgError() {
    if (disposed || thumbImg.hidden) return;
    const failedSrc = thumbImg.getAttribute?.("src") || "";
    if (!failedSrc || (loadedUrl && failedSrc !== loadedUrl)) return;
    failedBlobId = loadedBlobId || activeBlobId;
    loadedBlobId = "";
    loadedUrl = "";
    clearThumbImg();
    overlay.style.backgroundImage = lastFallbackBg;
  }
  thumbImg.addEventListener?.("error", onImgError);

  function requestBlobThumb(blobId) {
    if (!getThumbnail || !blobId) return;
    if (pendingBlobId === blobId || loadedBlobId === blobId || failedBlobId === blobId) return;
    const mySeq = ++reqSeq;
    const myBlobId = blobId;
    pendingBlobId = blobId;
    const applyEmpty = () => {
      if (disposed || mySeq !== reqSeq || myBlobId !== activeBlobId) return;
      pendingBlobId = "";
      loadedBlobId = "";
      loadedUrl = "";
      failedBlobId = myBlobId;
      clearThumbImg();
      overlay.style.backgroundImage = lastFallbackBg;
    };
    try {
      Promise.resolve(getThumbnail(myBlobId)).then((url) => {
        if (disposed || mySeq !== reqSeq || myBlobId !== activeBlobId) return;
        const cleanUrl = typeof url === "string" ? url.trim() : "";
        if (!cleanUrl) {
          applyEmpty();
          return;
        }
        pendingBlobId = "";
        loadedBlobId = myBlobId;
        loadedUrl = cleanUrl;
        failedBlobId = "";
        if (thumbImg.getAttribute?.("src") !== cleanUrl) {
          thumbImg.src = cleanUrl;
        }
        thumbImg.hidden = false;
        overlay.style.backgroundImage = SCRIM_BG;
      }, applyEmpty);
    } catch {
      applyEmpty();
    }
  }

  function update(nextSkin, nextHostScheme) {
    if (disposed || !nextSkin) return;
    const scheme = resolvePreviewScheme(nextSkin, nextHostScheme);
    const p = nextSkin.palette?.[scheme] || nextSkin.palette?.light;
    if (!p) return;
    const wpMode = nextSkin.wallpaper?.mode;
    const wpKey = wpMode === "procedural" ? nextSkin.wallpaper.procedural : wpMode;
    const blobId = wpMode === "blob" && typeof nextSkin.wallpaper?.blobId === "string"
      ? nextSkin.wallpaper.blobId.trim()
      : "";
    const wpOpacity = wpMode === "blob"
      ? Math.max(0.25, Math.min(1, Number(nextSkin.wallpaper?.opacity ?? 92) / 100))
      : 1;
    const sig = `${nextSkin.id}|${scheme}|${p.bg}|${p.sidebarBg}|${p.accent}|${p.text}|${p.userBubbleBg}|${p.composerBg}|${p.codeBg}|${wpKey}|${blobId}|${wpOpacity}|${nextSkin.material?.readingPlate ? 1 : 0}|${nextSkin.geometry?.radiusScale}`;
    if (sig === lastSig) return;
    lastSig = sig;

    root.style.background = p.bg;
    root.style.borderColor = p.line;
    if (wpMode === "blob" && blobId) {
      const fallbackBg = `radial-gradient(circle at 75% 24%, ${p.accentSoft}, transparent 68%)`;
      lastFallbackBg = fallbackBg;
      thumbImg.style.opacity = String(wpOpacity);
      if (blobId !== activeBlobId) {
        reqSeq += 1;
        activeBlobId = blobId;
        pendingBlobId = "";
        loadedBlobId = "";
        loadedUrl = "";
        failedBlobId = "";
        clearThumbImg();
      }
      if (loadedBlobId === blobId && loadedUrl) {
        if (thumbImg.getAttribute?.("src") !== loadedUrl) thumbImg.src = loadedUrl;
        thumbImg.hidden = false;
        overlay.style.backgroundImage = SCRIM_BG;
      } else {
        overlay.style.backgroundImage = fallbackBg;
        requestBlobThumb(blobId);
      }
    } else {
      if (activeBlobId || pendingBlobId || loadedBlobId || !thumbImg.hidden) {
        reqSeq += 1;
        activeBlobId = "";
        pendingBlobId = "";
        loadedBlobId = "";
        loadedUrl = "";
        failedBlobId = "";
        clearThumbImg();
      }
      lastFallbackBg = wpMode === "procedural"
        ? (PROCEDURAL_THUMB_BG[nextSkin.wallpaper.procedural] || "none")
        : (wpMode === "blob"
          ? `radial-gradient(circle at 75% 24%, ${p.accentSoft}, transparent 68%)`
          : "none");
      overlay.style.backgroundImage = lastFallbackBg;
    }

    sideBar.style.background = p.sidebarBg;
    sideBar.style.borderRightColor = p.line;
    sideAccentBar.style.background = p.accent;
    sideLine1.style.background = p.textMuted;
    sideLine2.style.background = p.line;

    headerBar.style.borderBottomColor = p.line;
    headerDot.style.background = p.accent;
    userBubble.style.background = p.userBubbleBg;
    userBubble.style.borderColor = p.line;

    aiCard.style.background = nextSkin.material?.readingPlate ? p.surfaceRaised : "transparent";
    aiCard.style.borderColor = nextSkin.material?.readingPlate ? p.line : "transparent";
    aiLine1.style.background = p.text;
    aiLine2.style.background = p.codeBg;
    aiLine2.style.borderColor = p.line;

    composer.style.background = p.composerBg;
    composer.style.borderColor = p.line;
    composer.style.borderRadius = nextSkin.geometry?.radiusScale === "sharp" ? "3px" : "8px";
    composerSend.style.background = p.accent;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    reqSeq += 1;
    activeBlobId = "";
    pendingBlobId = "";
    loadedBlobId = "";
    loadedUrl = "";
    failedBlobId = "";
    thumbImg.removeEventListener?.("error", onImgError);
    clearThumbImg();
  }

  update(skin, hostScheme);
  return { el: root, update, dispose };
}

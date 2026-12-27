import { pickAccessibleForeground } from "../model/contrast.js";
import { el, setCssVar } from "../utils/dom.js";
import { PROCEDURAL_THUMB_BG, resolvePreviewScheme } from "./skin-thumb.js";

const SCHEME_MODES = Object.freeze([
  { id: "host", label: "跟随" },
  { id: "light", label: "浅色" },
  { id: "dark", label: "深色" },
]);

const SCRIM_BG = "linear-gradient(180deg, rgba(0,0,0,.04), rgba(0,0,0,.18))";
const SAMPLE_USER_TEXT = "把卡片圆角调柔和一点";
const SAMPLE_REPLY_TEXT = "圆角已调到 8 像素。";
const SAMPLE_CODE_TEXT = ":root { --line: 1px; }\nbutton { border-radius: 8px; }";
const SAMPLE_PLACEHOLDER = "输入消息或粘贴主题…";

let instanceSeq = 0;

function formatSchemeTag(skin, effectiveScheme) {
  const label = effectiveScheme === "dark" ? "深" : "浅";
  if (skin?.appearance === "light") return "固定浅";
  if (skin?.appearance === "dark") return "固定深";
  return label;
}

function clampSplit(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 50;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function createSceneLayer(doc, { getThumbnail }) {
  const img = el(doc, "img", {
    class: "ekds-cmp-scene__img",
    alt: "",
    "aria-hidden": "true",
    decoding: "async",
    loading: "eager",
    hidden: true,
  });
  const glow = el(doc, "div", { class: "ekds-cmp-scene__glow", "aria-hidden": "true" });

  const railAccent = el(doc, "span", { class: "ekds-cmp-scene__rail-bar is-accent" });
  const railLine1 = el(doc, "span", { class: "ekds-cmp-scene__rail-bar" });
  const railLine2 = el(doc, "span", { class: "ekds-cmp-scene__rail-bar is-short" });
  const side = el(doc, "div", { class: "ekds-cmp-scene__side" }, railAccent, railLine1, railLine2);

  const headDot = el(doc, "span", { class: "ekds-cmp-scene__dot" });
  const headApp = el(doc, "span", { class: "ekds-cmp-scene__app", text: "外观预览" });
  const headScheme = el(doc, "span", { class: "ekds-cmp-scene__scheme" });
  const top = el(doc, "div", { class: "ekds-cmp-scene__top" }, headDot, headApp, headScheme);

  const userBubble = el(doc, "div", { class: "ekds-cmp-scene__ubub", text: SAMPLE_USER_TEXT });
  const replyText = el(doc, "p", { class: "ekds-cmp-scene__text", text: SAMPLE_REPLY_TEXT });
  const codeBlock = el(doc, "pre", { class: "ekds-cmp-scene__code" },
    el(doc, "code", { text: SAMPLE_CODE_TEXT }),
  );
  const aiMsg = el(doc, "div", { class: "ekds-cmp-scene__amsg" }, replyText, codeBlock);

  const placeholder = el(doc, "span", { class: "ekds-cmp-scene__placeholder", text: SAMPLE_PLACEHOLDER });
  const sendBtn = el(doc, "span", { class: "ekds-cmp-scene__send", text: "↑" });
  const composer = el(doc, "div", { class: "ekds-cmp-scene__composer" }, placeholder, sendBtn);

  const main = el(doc, "div", { class: "ekds-cmp-scene__main" }, top, userBubble, aiMsg, composer);
  const root = el(doc, "div", { class: "ekds-cmp-scene", "aria-hidden": "true" }, img, glow, side, main);

  let disposed = false;
  let lastSig = "";
  let lastFallbackBg = "none";
  let reqSeq = 0;
  let activeBlobId = "";
  let pendingBlobId = "";
  let loadedBlobId = "";
  let loadedUrl = "";
  let failedBlobId = "";

  function clearImg() {
    img.hidden = true;
    img.removeAttribute?.("src");
  }

  function onImgError() {
    if (disposed || img.hidden) return;
    const failedSrc = img.getAttribute?.("src") || "";
    if (!failedSrc || (loadedUrl && failedSrc !== loadedUrl)) return;
    failedBlobId = loadedBlobId || activeBlobId;
    loadedBlobId = "";
    loadedUrl = "";
    clearImg();
    glow.style.backgroundImage = lastFallbackBg;
  }
  img.addEventListener?.("error", onImgError);

  function requestBlobThumb(blobId) {
    if (!getThumbnail || !blobId) return;
    if (pendingBlobId === blobId || loadedBlobId === blobId || failedBlobId === blobId) return;
    const mySeq = ++reqSeq;
    const myBlobId = blobId;
    pendingBlobId = blobId;
    const applyFallback = () => {
      if (disposed || mySeq !== reqSeq || myBlobId !== activeBlobId) return;
      pendingBlobId = "";
      loadedBlobId = "";
      loadedUrl = "";
      failedBlobId = myBlobId;
      clearImg();
      glow.style.backgroundImage = lastFallbackBg;
    };
    try {
      Promise.resolve(getThumbnail(myBlobId)).then((url) => {
        if (disposed || mySeq !== reqSeq || myBlobId !== activeBlobId) return;
        const cleanUrl = typeof url === "string" ? url.trim() : "";
        if (!cleanUrl) {
          applyFallback();
          return;
        }
        pendingBlobId = "";
        loadedBlobId = myBlobId;
        loadedUrl = cleanUrl;
        failedBlobId = "";
        if (img.getAttribute?.("src") !== cleanUrl) img.src = cleanUrl;
        img.hidden = false;
        glow.style.backgroundImage = SCRIM_BG;
      }, applyFallback);
    } catch {
      applyFallback();
    }
  }

  function update(skin, hostScheme) {
    if (disposed || !skin) return;
    const scheme = resolvePreviewScheme(skin, hostScheme);
    const p = skin.palette?.[scheme] || skin.palette?.light || skin.palette?.dark;
    if (!p) return;

    const bg = p.bg || (scheme === "dark" ? "#111827" : "#ffffff");
    const sidebarBg = p.sidebarBg || bg;
    const surfaceRaised = p.surfaceRaised || bg;
    const line = p.line || "rgba(128,128,128,.24)";
    const text = p.text || (scheme === "dark" ? "#f3f4f6" : "#111827");
    const textMuted = p.textMuted || text;
    const accent = p.accent || "#1783ff";
    const accentSoft = p.accentSoft || accent;
    const userBubbleBg = p.userBubbleBg || surfaceRaised;
    const composerBg = p.composerBg || surfaceRaised;
    const codeBg = p.codeBg || sidebarBg;
    const wpMode = skin.wallpaper?.mode || "none";
    const wpProc = wpMode === "procedural" ? (skin.wallpaper?.procedural || "") : "";
    const blobId = wpMode === "blob" && typeof skin.wallpaper?.blobId === "string"
      ? skin.wallpaper.blobId.trim()
      : "";
    const wpOpacity = wpMode === "blob"
      ? Math.max(0.25, Math.min(1, Number(skin.wallpaper?.opacity ?? 92) / 100))
      : 1;
    const readingPlate = Boolean(skin.material?.readingPlate);
    const sharp = skin.geometry?.radiusScale === "sharp";

    const sig = `${skin.id}|${scheme}|${accentSoft}|${bg}|${sidebarBg}|${surfaceRaised}|${line}|${text}|${textMuted}|${accent}|${userBubbleBg}|${composerBg}|${codeBg}|${wpMode}|${wpProc}|${blobId}|${wpOpacity}|${readingPlate ? 1 : 0}|${sharp ? 1 : 0}`;
    if (sig === lastSig) return;
    lastSig = sig;

    root.style.background = bg;
    root.style.color = text;

    if (wpMode === "blob" && blobId) {
      lastFallbackBg = `radial-gradient(circle at 75% 24%, ${accentSoft}, transparent 68%)`;
      img.style.opacity = String(wpOpacity);
      if (blobId !== activeBlobId) {
        reqSeq += 1;
        activeBlobId = blobId;
        pendingBlobId = "";
        loadedBlobId = "";
        loadedUrl = "";
        failedBlobId = "";
        clearImg();
      }
      if (loadedBlobId === blobId && loadedUrl) {
        if (img.getAttribute?.("src") !== loadedUrl) img.src = loadedUrl;
        img.hidden = false;
        glow.style.backgroundImage = SCRIM_BG;
      } else {
        glow.style.backgroundImage = lastFallbackBg;
        requestBlobThumb(blobId);
      }
    } else {
      if (activeBlobId || pendingBlobId || loadedBlobId || !img.hidden) {
        reqSeq += 1;
        activeBlobId = "";
        pendingBlobId = "";
        loadedBlobId = "";
        loadedUrl = "";
        failedBlobId = "";
        clearImg();
      }
      lastFallbackBg = wpMode === "procedural"
        ? (PROCEDURAL_THUMB_BG[wpProc] || "none")
        : (wpMode === "blob"
          ? `radial-gradient(circle at 75% 24%, ${accentSoft}, transparent 68%)`
          : "none");
      glow.style.backgroundImage = lastFallbackBg;
    }

    side.style.background = sidebarBg;
    side.style.borderRightColor = line;
    railAccent.style.background = accent;
    railLine1.style.background = textMuted;
    railLine2.style.background = line;

    top.style.borderBottomColor = line;
    headDot.style.background = accent;
    headApp.style.color = text;
    headScheme.textContent = scheme === "dark" ? "深色" : "浅色";
    headScheme.style.color = textMuted;

    userBubble.style.background = userBubbleBg;
    userBubble.style.borderColor = line;
    userBubble.style.color = text;
    userBubble.style.borderRadius = sharp ? "3px" : "8px 8px 2px 8px";

    aiMsg.style.background = readingPlate ? surfaceRaised : "transparent";
    aiMsg.style.borderColor = readingPlate ? line : "transparent";
    aiMsg.style.borderRadius = sharp ? "3px" : "7px";
    replyText.style.color = text;

    codeBlock.style.background = codeBg;
    codeBlock.style.borderColor = line;
    codeBlock.style.color = text;
    codeBlock.style.borderRadius = sharp ? "2px" : "5px";

    composer.style.background = composerBg;
    composer.style.borderColor = line;
    composer.style.borderRadius = sharp ? "3px" : "8px";
    placeholder.style.color = textMuted;
    sendBtn.style.background = accent;
    sendBtn.style.color = pickAccessibleForeground(accent).color;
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
    img.removeEventListener?.("error", onImgError);
    clearImg();
  }

  return { el: root, update, dispose };
}

export function createSkinCompare({
  doc,
  snap,
  allSkins,
  initialTargetId = "",
  getThumbnail,
  onApply,
  onClose,
}) {
  instanceSeq += 1;
  const panelId = `ekds-cmp-panel-${instanceSeq}`;
  const selectId = `ekds-cmp-select-${instanceSeq}`;
  const cleanupFns = [];

  let disposed = false;
  let applying = false;
  let split = 50;
  let previewSchemeMode = "host";
  let currentSnap = snap || {};
  let currentSkins = Array.isArray(allSkins) ? allSkins : [];
  let selectedTargetId = initialTargetId || "";

  function on(target, eventName, handler) {
    if (!target?.addEventListener) return;
    target.addEventListener(eventName, handler);
    cleanupFns.push(() => {
      try { target.removeEventListener(eventName, handler); } catch {}
    });
  }

  function resolveActiveSkin() {
    if (currentSnap.effectiveSkin) return currentSnap.effectiveSkin;
    const activeId = currentSnap.activeSkinId;
    if (activeId) {
      const found = currentSkins.find((s) => s.id === activeId);
      if (found) return found;
    }
    return currentSkins[0] || null;
  }

  function resolveCandidateSkin(activeSkin) {
    const activeId = activeSkin?.id || "";
    const recentIds = Array.isArray(currentSnap.preferences?.recentSkinIds)
      ? currentSnap.preferences.recentSkinIds
      : [];
    const byId = new Map(currentSkins.map((s) => [s.id, s]));

    if (selectedTargetId && selectedTargetId !== activeId && byId.has(selectedTargetId)) {
      return byId.get(selectedTargetId);
    }
    for (const id of recentIds) {
      if (id && id !== activeId && byId.has(id)) return byId.get(id);
    }
    for (const s of currentSkins) {
      if (s.id !== activeId) return s;
    }
    return null;
  }

  function resolveEffectiveHostScheme() {
    if (previewSchemeMode === "light" || previewSchemeMode === "dark") return previewSchemeMode;
    return currentSnap.scheme === "dark" ? "dark" : "light";
  }

  // Header: title + local light/dark preview switcher
  const schemeButtons = new Map();
  const schemeGroup = el(doc, "div", {
    class: "ekds-cmp__scheme-group",
    role: "group",
    "aria-label": "明暗预览",
  });
  for (const mode of SCHEME_MODES) {
    const btn = el(doc, "button", {
      type: "button",
      class: "ekds-cmp__seg" + (mode.id === previewSchemeMode ? " is-active" : ""),
      "aria-pressed": mode.id === previewSchemeMode ? "true" : "false",
      "data-cmp-scheme": mode.id,
      text: mode.label,
    });
    on(btn, "click", () => {
      if (previewSchemeMode === mode.id) return;
      previewSchemeMode = mode.id;
      syncSchemeButtons();
      render();
    });
    schemeButtons.set(mode.id, btn);
    schemeGroup.append(btn);
  }

  const head = el(doc, "div", { class: "ekds-cmp__head" },
    el(doc, "span", { class: "ekds-cmp__title", text: "同屏对比" }),
    schemeGroup,
  );

  // Target skin picker
  const selectLabel = el(doc, "label", {
    class: "ekds-cmp__picker-label",
    for: selectId,
    text: "对比",
  });
  const selectEl = el(doc, "select", {
    class: "ekds-select ekds-cmp__select",
    id: selectId,
    "aria-label": "选择要对比的皮肤",
  });
  on(selectEl, "change", () => {
    selectedTargetId = String(selectEl.value || "");
    render();
  });
  const pickerRow = el(doc, "div", { class: "ekds-cmp__picker" }, selectLabel, selectEl);

  // Non-overlapping labels for left/right sides
  const leftNameEl = el(doc, "span", { class: "ekds-cmp__label-name" });
  const leftSchemeEl = el(doc, "span", { class: "ekds-cmp__label-scheme" });
  const rightNameEl = el(doc, "span", { class: "ekds-cmp__label-name" });
  const rightSchemeEl = el(doc, "span", { class: "ekds-cmp__label-scheme" });
  const labelsRow = el(doc, "div", { class: "ekds-cmp__labels" },
    el(doc, "div", { class: "ekds-cmp__label is-left" },
      el(doc, "span", { class: "ekds-cmp__label-role", text: "当前" }),
      leftNameEl,
      leftSchemeEl,
    ),
    el(doc, "div", { class: "ekds-cmp__label is-right" },
      el(doc, "span", { class: "ekds-cmp__label-role", text: "对比" }),
      rightNameEl,
      rightSchemeEl,
    ),
  );

  // Stacked identical scene layers + native keyboard-adjustable range slider
  const leftScene = createSceneLayer(doc, { getThumbnail });
  const rightScene = createSceneLayer(doc, { getThumbnail });
  const leftWrap = el(doc, "div", { class: "ekds-cmp__layer ekds-cmp__layer--left", "aria-hidden": "true" }, leftScene.el);
  const rightWrap = el(doc, "div", { class: "ekds-cmp__layer ekds-cmp__layer--right", "aria-hidden": "true" }, rightScene.el);

  const rangeInput = el(doc, "input", {
    class: "ekds-cmp__range",
    type: "range",
    min: "0",
    max: "100",
    step: "1",
    value: String(split),
    "aria-label": "左右滑动或使用方向键调节外观对比分界",
  });
  const dividerKnob = el(doc, "span", { class: "ekds-cmp__knob", "aria-hidden": "true", text: "‹›" });
  const divider = el(doc, "div", { class: "ekds-cmp__divider", "aria-hidden": "true" }, dividerKnob);

  const stage = el(doc, "div", { class: "ekds-cmp__stage" },
    rightWrap,
    leftWrap,
    rangeInput,
    divider,
  );
  setCssVar(stage, "--ekds-cmp-split", `${split}%`);

  const emptyNote = el(doc, "p", {
    class: "ekds-cmp__empty",
    role: "status",
    "aria-live": "polite",
    text: "当前只有一套皮肤，暂无可对比对象。",
    hidden: true,
  });

  const fixedNote = el(doc, "p", {
    class: "ekds-cmp__note",
    role: "status",
    "aria-live": "polite",
    hidden: true,
  });

  const readoutEl = el(doc, "span", { class: "ekds-cmp__readout" });
  const resetSplitBtn = el(doc, "button", {
    type: "button",
    class: "ekds-link-btn ekds-cmp__reset",
    text: "居中",
    title: "重置分界线到 50%",
  });
  on(resetSplitBtn, "click", () => setSplit(50));
  const metaRow = el(doc, "div", { class: "ekds-cmp__meta" }, readoutEl, resetSplitBtn);

  const applyBtnText = el(doc, "span", { class: "ekds-cmp__apply-text", text: "应用对比皮肤" });
  const applyBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-primary ekds-btn-sm ekds-cmp__apply",
  }, applyBtnText);
  const exitBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm ekds-cmp__exit",
    text: "退出",
  });
  const actionsRow = el(doc, "div", { class: "ekds-cmp__actions" }, applyBtn, exitBtn);

  const root = el(doc, "section", {
    class: "ekds-cmp",
    id: panelId,
    role: "region",
    "aria-label": "皮肤同屏对比试衣",
    "data-ekdp-skin-compare": "1",
  }, head, pickerRow, labelsRow, stage, emptyNote, fixedNote, metaRow, actionsRow);

  function syncSchemeButtons() {
    for (const [id, btn] of schemeButtons) {
      const onState = id === previewSchemeMode;
      btn.classList.toggle("is-active", onState);
      btn.setAttribute("aria-pressed", onState ? "true" : "false");
    }
  }

  function updateSplitAria() {
    const activeSkin = resolveActiveSkin();
    const targetSkin = resolveCandidateSkin(activeSkin);
    const rightPct = 100 - split;
    const leftName = activeSkin?.name || "当前皮肤";
    const rightName = targetSkin?.name || "对比皮肤";
    rangeInput.setAttribute("aria-valuetext", `${leftName} ${split}%，${rightName} ${rightPct}%`);
    readoutEl.textContent = `当前 ${split}% · 对比 ${rightPct}%`;
    resetSplitBtn.disabled = split === 50;
  }

  function setSplit(nextVal) {
    split = clampSplit(nextVal);
    if (String(rangeInput.value) !== String(split)) rangeInput.value = String(split);
    setCssVar(stage, "--ekds-cmp-split", `${split}%`);
    updateSplitAria();
  }

  function onRangeInput() {
    setSplit(rangeInput.value);
  }
  on(rangeInput, "input", onRangeInput);
  on(rangeInput, "change", onRangeInput);
  on(rangeInput, "dblclick", () => setSplit(50));

  on(exitBtn, "click", () => {
    if (typeof onClose === "function") onClose();
  });

  on(applyBtn, "click", () => {
    if (applying || disposed) return;
    const activeSkin = resolveActiveSkin();
    const targetSkin = resolveCandidateSkin(activeSkin);
    if (!targetSkin || targetSkin.id === activeSkin?.id || typeof onApply !== "function") return;
    const prevActiveId = activeSkin?.id || "";
    applying = true;
    applyBtn.disabled = true;
    void (async () => {
      try {
        const applied = await onApply(targetSkin);
        if (!disposed && applied && prevActiveId && prevActiveId !== targetSkin.id) {
          selectedTargetId = prevActiveId;
        }
      } finally {
        applying = false;
        if (!disposed) render();
      }
    })();
  });

  on(root, "keydown", (e) => {
    if (e.key === "Escape" && !e.defaultPrevented) {
      e.preventDefault();
      e.stopPropagation();
      if (typeof onClose === "function") onClose();
    }
  });

  function syncSelectOptions(activeSkin, targetSkin) {
    const activeId = activeSkin?.id || "";
    const optionSig = currentSkins.map((s) => `${s.id}:${s.id === activeId ? 1 : 0}:${s.name}`).join("|");
    if (selectEl.getAttribute?.("data-sig") !== optionSig) {
      while (selectEl.firstChild) selectEl.removeChild(selectEl.firstChild);
      for (const skin of currentSkins) {
        if (skin.id === activeId) continue;
        const opt = el(doc, "option", {
          value: skin.id,
          text: skin.name || skin.id,
        });
        selectEl.append(opt);
      }
      selectEl.setAttribute?.("data-sig", optionSig);
    }
    const desired = targetSkin?.id || "";
    if (selectEl.value !== desired) selectEl.value = desired;
    selectEl.disabled = !targetSkin;
  }

  function render() {
    if (disposed) return;
    const activeSkin = resolveActiveSkin();
    const targetSkin = resolveCandidateSkin(activeSkin);
    if (targetSkin) selectedTargetId = targetSkin.id;
    else selectedTargetId = "";

    const hasComparison = Boolean(activeSkin && targetSkin && targetSkin.id !== activeSkin.id);
    syncSelectOptions(activeSkin, targetSkin);
    pickerRow.hidden = !hasComparison;
    labelsRow.hidden = !hasComparison;
    stage.hidden = !hasComparison;
    metaRow.hidden = !hasComparison;
    emptyNote.hidden = hasComparison;

    if (!hasComparison) {
      fixedNote.hidden = true;
      applyBtn.disabled = true;
      applyBtnText.textContent = "应用对比皮肤";
      applyBtn.removeAttribute("title");
      return;
    }

    const hostScheme = resolveEffectiveHostScheme();
    const leftScheme = resolvePreviewScheme(activeSkin, hostScheme);
    const rightScheme = resolvePreviewScheme(targetSkin, hostScheme);

    leftNameEl.textContent = activeSkin.name || activeSkin.id;
    leftNameEl.title = activeSkin.name || activeSkin.id;
    leftSchemeEl.textContent = formatSchemeTag(activeSkin, leftScheme);

    rightNameEl.textContent = targetSkin.name || targetSkin.id;
    rightNameEl.title = targetSkin.name || targetSkin.id;
    rightSchemeEl.textContent = formatSchemeTag(targetSkin, rightScheme);

    leftScene.update(activeSkin, hostScheme);
    rightScene.update(targetSkin, hostScheme);

    const fixedNotes = [];
    if (previewSchemeMode !== "host") {
      if (activeSkin.appearance === "light" || activeSkin.appearance === "dark") {
        fixedNotes.push(`「${activeSkin.name}」固定${activeSkin.appearance === "dark" ? "深色" : "浅色"}`);
      }
      if (targetSkin.appearance === "light" || targetSkin.appearance === "dark") {
        fixedNotes.push(`「${targetSkin.name}」固定${targetSkin.appearance === "dark" ? "深色" : "浅色"}`);
      }
    }
    if (fixedNotes.length > 0) {
      fixedNote.textContent = `${fixedNotes.join("，")}，应用后不随明暗切换。`;
      fixedNote.hidden = false;
    } else {
      fixedNote.hidden = true;
    }

    applyBtn.disabled = applying;
    applyBtnText.textContent = applying ? "应用中…" : `应用「${targetSkin.name}」`;
    applyBtn.title = `应用皮肤：${targetSkin.name}`;
    applyBtn.setAttribute("aria-label", `应用对比皮肤 ${targetSkin.name}`);
    updateSplitAria();
  }

  function sync(nextSnap, nextSkins) {
    if (disposed) return;
    if (nextSnap) currentSnap = nextSnap;
    if (Array.isArray(nextSkins)) currentSkins = nextSkins;
    render();
  }

  function focusInitial() {
    if (disposed) return;
    if (!stage.hidden) rangeInput.focus?.();
    else exitBtn.focus?.();
  }

  function getSelectedTargetId() {
    return selectedTargetId;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    while (cleanupFns.length > 0) {
      const fn = cleanupFns.pop();
      fn();
    }
    leftScene.dispose();
    rightScene.dispose();
    root.remove?.();
  }

  render();
  return {
    el: root,
    id: panelId,
    sync,
    focusInitial,
    getSelectedTargetId,
    dispose,
  };
}

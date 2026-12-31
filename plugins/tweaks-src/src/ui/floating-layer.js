import floatingCss from "../styles/floating.css";
import { OFFICIAL_SKIN_ID } from "../model/skin-schema.js";
import { setLayerPaused, shouldAnimate } from "../services/host-observer.js";
import { STYLE_OWNER_ATTR, isOwnedTweaksNode, isRootOwner, nextTweaksOwnerId } from "../services/host-style.js";
import { el, prefersReducedMotion, safeQueryFirst, setCssVar, watchMotionPreference } from "../utils/dom.js";

const COMPOSER_FX_SELECTORS = Object.freeze([".composer-card", ".composer", '[data-ekds-region="composer"]']);
const QUICK_PANEL_SELECTORS = '.pt-shell, aside.session-info, [data-ekdp-skin-studio="1"]';

export function createComposerEffectManager(docProvider = () => globalThis.document, { ownerId = nextTweaksOwnerId() } = {}) {
  let fxEl = null;
  let activeEffect = "none";
  let disposed = false;
  const doc = docProvider();
  const flakes = [
    [-0.18, 3, 10.8], [0.12, 3.5, 9.4], [0.42, 3.2, 11.6],
    [-0.08, 4, 8.2], [0.28, 4.5, 7.4], [0.62, 4.2, 10.2],
    [0.05, 5, 6.8], [0.48, 6, 7.8],
  ];

  function styleFlake(flake, index) {
    setCssVar(flake, "--cfx-s", `${flakes[index][1]}px`);
    setCssVar(flake, "--cfx-o", (0.6 + (index % 3) * 0.12).toFixed(2));
  }

  function claimExisting() {
    const currentDoc = docProvider();
    if (!currentDoc) return null;
    const existing = currentDoc.querySelector?.("[data-ekdp-composer-fx]");
    if (existing?.isConnected) {
      fxEl = existing;
      fxEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      Array.from(existing.children).slice(0, flakes.length).forEach(styleFlake);
      activeEffect = existing.getAttribute?.("data-ekdp-composer-fx") || "snow";
      return fxEl;
    }
    return null;
  }

  function removeLayer() {
    if (fxEl && isOwnedTweaksNode(fxEl, ownerId)) {
      fxEl.remove?.();
    }
    fxEl = null;
    activeEffect = "none";
    const currentDoc = docProvider() || doc;
    for (const stale of currentDoc?.querySelectorAll?.("[data-ekdp-composer-fx]") || []) {
      if (isOwnedTweaksNode(stale, ownerId)) stale.remove?.();
    }
  }

  function sync(effect, { lowPower = false } = {}) {
    const currentDoc = docProvider();
    if (disposed || !isRootOwner(currentDoc, ownerId)) return;
    if (!currentDoc?.body || effect !== "snow") {
      removeLayer();
      return;
    }
    // The layer lives inside the composer card and hovers over its top edge,
    // so it can never paint over the composer itself, dialogs or the pet.
    const composer = safeQueryFirst(currentDoc, COMPOSER_FX_SELECTORS)?.element;
    if (!composer?.isConnected) {
      removeLayer();
      return;
    }
    const paused = lowPower || !shouldAnimate(docProvider) || prefersReducedMotion();
    if (fxEl?.isConnected && activeEffect === effect && fxEl.parentElement === composer) {
      fxEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      setLayerPaused(fxEl, paused);
      return;
    }
    const existing = composer.querySelector?.(`[data-ekdp-composer-fx="${effect}"]`);
    if (existing?.isConnected && existing.parentElement === composer) {
      fxEl = existing;
      fxEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      Array.from(existing.children).slice(0, flakes.length).forEach(styleFlake);
      activeEffect = effect;
      setLayerPaused(fxEl, paused);
      return;
    }
    removeLayer();
    const layer = el(currentDoc, "div", {
      "data-ekdp-composer-fx": "snow",
      "data-ekdp-managed": "1",
      [STYLE_OWNER_ATTR]: ownerId,
      "aria-hidden": "true",
    });
    for (let index = 0; index < flakes.length; index += 1) {
      const [drift, , duration] = flakes[index];
      const flake = el(currentDoc, "span", { class: `ekdp-cfx-flake is-${index < 3 ? "far" : index < 6 ? "mid" : "near"}` });
      setCssVar(flake, "--cfx-x", `${8 + index * 12}%`);
      styleFlake(flake, index);
      setCssVar(flake, "--cfx-d", `${duration}s`);
      setCssVar(flake, "--cfx-delay", `${(-index * 1.37).toFixed(2)}s`);
      setCssVar(flake, "--cfx-drift", `${Math.round(drift * 80)}px`);
      setCssVar(flake, "--cfx-sway-a", `${index % 2 ? 7 : -7}px`);
      setCssVar(flake, "--cfx-sway-b", `${index % 2 ? -5 : 5}px`);
      layer.append(flake);
    }
    composer.append(layer);
    fxEl = layer;
    activeEffect = effect;
    setLayerPaused(fxEl, paused);
  }

  return {
    claimExisting,
    sync,
    stopMotion() {
      disposed = true;
    },
    remove() {
      disposed = true;
      removeLayer();
    },
  };
}

export function createBackdropManager(docProvider = () => globalThis.document, { ownerId = nextTweaksOwnerId() } = {}) {
  let backdropEl = null;

  function claimExisting() {
    const doc = docProvider();
    if (!doc?.body) return null;
    const existing = doc.querySelector?.('[data-ekdp-skin-backdrop="1"]');
    if (existing?.isConnected && existing.parentNode === doc.body) {
      backdropEl = existing;
      backdropEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      return backdropEl;
    }
    return null;
  }

  function remove() {
    if (backdropEl && isOwnedTweaksNode(backdropEl, ownerId)) {
      backdropEl.remove?.();
    }
    backdropEl = null;
    for (const stale of docProvider()?.querySelectorAll?.('[data-ekdp-skin-backdrop="1"]') || []) {
      if (isOwnedTweaksNode(stale, ownerId)) stale.remove?.();
    }
  }

  function sync(active) {
    const doc = docProvider();
    if (!doc?.body || !active) {
      remove();
      return;
    }
    if (backdropEl?.isConnected && backdropEl.parentNode === doc.body) {
      backdropEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      return;
    }
    const existing = doc.querySelector?.('[data-ekdp-skin-backdrop="1"]');
    if (existing?.isConnected && existing.parentNode === doc.body) {
      backdropEl = existing;
      backdropEl.setAttribute?.(STYLE_OWNER_ATTR, ownerId);
      return;
    }
    remove();
    backdropEl = el(doc, "div", {
      "data-ekdp-skin-backdrop": "1",
      "data-ekdp-managed": "1",
      [STYLE_OWNER_ATTR]: ownerId,
      "aria-hidden": "true",
    },
      el(doc, "div", { "data-ekdp-skin-backdrop-media": "1" }),
      el(doc, "div", { "data-ekdp-skin-backdrop-scrim": "1" }),
    );
    doc.body.insertBefore(backdropEl, doc.body.firstChild || null);
  }

  return { claimExisting, sync, remove };
}

function seededUnit(seed) {
  const value = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return value - Math.floor(value);
}

function buildCssParticles(container, doc, effect, intensity) {
  container.replaceChildren();
  const count = effect === "snow"
    ? Math.min(60, 20 + Math.round(intensity * 0.4))
    : Math.max(6, Math.min(12, Math.round((effect === "stardust" ? 18 : 14) * intensity / 120)));
  for (let index = 0; index < count; index += 1) {
    const u1 = seededUnit(index * 7 + 1);
    const u2 = seededUnit(index * 7 + 2);
    const u3 = seededUnit(index * 7 + 3);
    const u4 = seededUnit(index * 7 + 4);
    const u5 = seededUnit(index * 7 + 5);
    const duration = effect === "sakura" ? 11 + u2 * 10 : effect === "snow" ? 10 + u2 * 9 : 14 + u2 * 12;
    const particle = el(doc, "span", { class: `ekdp-skin-particle is-${effect}` });
    particle.style.left = `${(u1 * 96 + 2).toFixed(2)}%`;
    setCssVar(particle, "--ekdp-p-dur", `${duration.toFixed(2)}s`);
    setCssVar(particle, "--ekdp-p-delay", `${(-u3 * duration).toFixed(2)}s`);
    setCssVar(particle, "--ekdp-p-drift", `${Math.round(effect === "sakura" ? -45 - u4 * 90 : (u4 - 0.5) * 70)}px`);
    setCssVar(particle, "--ekdp-p-size", `${(effect === "sakura" ? 6 + u5 * 5 : effect === "snow" ? 3 + u5 * 3.5 : 2.4 + u5 * 3.2).toFixed(1)}px`);
    setCssVar(particle, "--ekdp-p-opacity", (effect === "snow" ? 0.55 + u5 * 0.3 : 0.28 + u5 * 0.44).toFixed(3));
    container.append(particle);
  }
}

export function createFloatingSkinRenderer(runtime) {
  return function renderFloatingLayer(element) {
    const doc = element.ownerDocument || globalThis.document;
    if (!doc) return () => {};
    Object.assign(element.style, { pointerEvents: "none", position: "fixed", inset: "0" });
    element.dataset.ekdpLayer = "ambient";
    element.dataset.ekdpManaged = "1";

    const styleEl = el(doc, "style", { text: floatingCss, "data-ekdp-managed": "1" });
    const particlesEl = el(doc, "div", { class: "ekdp-skin-particles", "data-ekdp-skin-particles": "1", "aria-hidden": "true", hidden: true });
    const overlayEl = el(doc, "div", { class: "ekdp-skin-ambient-overlay", "aria-hidden": "true", hidden: true });
    const stickerImg = el(doc, "img", { class: "ekdp-skin-sticker", alt: "", "aria-hidden": "true", hidden: true });
    const pillDot = el(doc, "span", { class: "ekdp-skin-quick-swatch" });
    const pillLabel = el(doc, "span");
    const pillBtn = el(doc, "button", { type: "button", class: "ekdp-skin-quick-pill", "aria-haspopup": "dialog", "aria-expanded": "false" }, pillDot, pillLabel);
    const noticeEl = el(doc, "div", { class: "ekdp-skin-quick-notice", role: "status", "aria-live": "polite", title: "点击关闭提示", hidden: true });
    const menuEl = el(doc, "div", { class: "ekdp-skin-quick-menu", role: "dialog", "aria-label": "快捷换肤", hidden: true });
    const quickWrap = el(doc, "div", { class: "ekdp-skin-quick-wrap", "data-ekdp-skin-quick-switcher": "1", "data-ekdp-chat-only": "1", hidden: true }, pillBtn, noticeEl, menuEl);
    const host = el(doc, "div", { class: "ekdp-skin-floating", "data-ekdp-managed": "1" }, styleEl, particlesEl, overlayEl, stickerImg, quickWrap);
    element.replaceChildren(host);

    let menuOpen = false;
    let disposed = false;
    let lastParticleKey = "";
    let lastPillKey = "";
    let lastMenuKey = "";
    let lastRightOffsetPx = -1;
    let lastTopOffsetPx = -1;
    let lastMenuMaxW = "";
    let lastMenuMaxH = "";
    let noticeTimer = null;
    let noticeActive = false;
    let resizeRaf = null;
    let resizeObserver = null;
    const observedPanels = new Set();

    function hideNotice() {
      if (noticeTimer) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      if (!noticeActive) return;
      noticeActive = false;
      noticeEl.hidden = true;
      noticeEl.textContent = "";
      if (!disposed) sync();
    }

    function showNotice(message, isError = false) {
      if (disposed) return;
      if (noticeTimer) clearTimeout(noticeTimer);
      noticeActive = true;
      noticeEl.textContent = String(message || "");
      noticeEl.className = "ekdp-skin-quick-notice" + (isError ? " is-error" : "");
      noticeEl.hidden = false;
      quickWrap.hidden = false;
      syncQuickOffset();
      noticeTimer = setTimeout(() => {
        noticeTimer = null;
        hideNotice();
      }, 4200);
    }

    async function selectSkinWithFeedback(skin) {
      try {
        const res = await runtime.selectSkin(skin.id);
        if (res && res.ok === false) {
          const detail = res.error ? `（${res.error}）` : "";
          showNotice(`已切换为「${skin.name}」，但保存失败，仅临时生效${detail}`, true);
        }
      } catch (err) {
        showNotice(err?.message || `切换「${skin.name}」失败`, true);
      }
    }

    async function updatePrefsWithFeedback(patch, label) {
      try {
        const res = await runtime.updatePreferences(patch);
        if (res && res.ok === false) {
          const detail = res.error ? `（${res.error}）` : "";
          showNotice(`${label}保存失败，仅临时生效${detail}`, true);
        }
      } catch (err) {
        showNotice(err?.message || `${label}失败`, true);
      }
    }

    function closeMenu() {
      if (!menuOpen) return;
      menuOpen = false;
      lastMenuKey = "";
      menuEl.hidden = true;
      pillBtn.setAttribute("aria-expanded", "false");
      element.dataset.ekdpLayer = "ambient";
    }

    function renderQuickMenu({ force = false } = {}) {
      const snap = runtime.getSnapshot();
      const active = snap.effectiveSkin;
      const prefs = snap.preferences;
      const scheme = snap.scheme === "dark" ? "dark" : "light";
      const allSkins = runtime.getAllSkins();
      const skinById = new Map(allSkins.map((skin) => [skin.id, skin]));
      const favorites = new Set(prefs.favoriteSkinIds || []);
      const recentSource = Array.isArray(prefs.recentSkinIds) ? prefs.recentSkinIds : [];
      const recentIds = [];
      const recentSeen = new Set();
      for (const id of recentSource) {
        if (!id || id === active.id || recentSeen.has(id) || !skinById.has(id)) continue;
        recentSeen.add(id);
        recentIds.push(id);
        if (recentIds.length >= 3) break;
      }
      const recentSet = new Set(recentIds);
      const prevSkin = recentIds.length > 0 ? skinById.get(recentIds[0]) : null;

      const ordered = [];
      const added = new Set();
      const pushSkin = (skin) => {
        if (!skin || added.has(skin.id) || ordered.length >= 12) return;
        added.add(skin.id);
        ordered.push(skin);
      };
      // Guarantee official and current active skin remain visible, then up to 3 recent, favorites, custom, and others.
      pushSkin(skinById.get(OFFICIAL_SKIN_ID));
      pushSkin(skinById.get(active.id));
      for (const id of recentIds) pushSkin(skinById.get(id));
      for (const skin of allSkins) {
        if (favorites.has(skin.id)) pushSkin(skin);
      }
      for (const skin of allSkins) {
        if (skin.tier === "custom" || !skin.builtin) pushSkin(skin);
      }
      for (const skin of allSkins) pushSkin(skin);

      const menuKey = [
        active.id,
        scheme,
        prefs.quickSwitcherCollapsed ? 1 : 0,
        prefs.soundMuted ? 1 : 0,
        recentIds.join(","),
        prevSkin?.id || "",
        ordered.map((skin) => `${skin.id}:${skin.name}:${skin.tier}:${skin.builtin ? 1 : 0}:${skin.palette?.[scheme]?.accent || ""}`).join(","),
      ].join("|");
      // Keep live interactive menu buttons mounted across focus/activity events;
      // replacing children between pointerdown/focusin and click drops the click.
      if (!force && menuKey === lastMenuKey && menuEl.childElementCount > 0) return;
      lastMenuKey = menuKey;
      const list = el(doc, "div", { class: "ekdp-skin-quick-list" });
      for (const skin of ordered) {
        const isOfficial = skin.id === OFFICIAL_SKIN_ID;
        const isActive = skin.id === active.id;
        const tag = isOfficial
          ? "原版"
          : isActive
            ? "当前"
            : recentSet.has(skin.id)
              ? "最近"
              : skin.tier === "showcase"
                ? "高定"
                : skin.tier === "custom"
                  ? "自建"
                  : "轻量";
        list.append(el(doc, "button", {
          type: "button",
          class: "ekdp-skin-quick-item" + (isActive ? " is-active" : ""),
          "aria-current": isActive ? "true" : undefined,
          onClick: (event) => {
            event.stopPropagation();
            closeMenu();
            void selectSkinWithFeedback(skin);
          },
        },
          el(doc, "span", { class: "ekdp-skin-quick-swatch", style: { background: skin.palette?.[scheme]?.accent || "#1783ff" } }),
          el(doc, "span", { class: "ekdp-skin-quick-item__name", text: skin.name }),
          el(doc, "span", { class: "ekdp-skin-quick-item__tag", text: tag }),
        ));
      }
      const prevBtn = prevSkin
        ? el(doc, "button", {
          type: "button",
          class: "ekdp-skin-quick-prev",
          title: `切回上一套：${prevSkin.name}`,
          "aria-label": `切回上一套：${prevSkin.name}`,
          text: `↩ 切回：${prevSkin.name}`,
          onClick: (event) => {
            event.stopPropagation();
            closeMenu();
            void selectSkinWithFeedback(prevSkin);
          },
        })
        : el(doc, "button", {
          type: "button",
          class: "ekdp-skin-quick-prev",
          disabled: true,
          title: "暂无可切回的上一套皮肤",
          text: "↩ 切回上一套（暂无）",
        });
      menuEl.replaceChildren(
        el(doc, "div", { class: "ekdp-skin-quick-menu__head" },
          el(doc, "span", { text: "快捷换肤" }),
          el(doc, "button", { type: "button", class: "ekdp-skin-quick-close", text: "收起", onClick: (event) => { event.stopPropagation(); closeMenu(); } }),
        ),
        list,
        el(doc, "div", { class: "ekdp-skin-quick-foot" },
          prevBtn,
          el(doc, "button", { type: "button", text: "打开皮肤中心", onClick: (event) => { event.stopPropagation(); closeMenu(); runtime.openStudio("gallery"); } }),
          el(doc, "button", { type: "button", text: prefs.quickSwitcherCollapsed ? "展开胶囊" : "收成圆点", onClick: (event) => { event.stopPropagation(); closeMenu(); void updatePrefsWithFeedback({ quickSwitcherCollapsed: !prefs.quickSwitcherCollapsed }, "胶囊状态"); } }),
          el(doc, "button", { type: "button", text: prefs.soundMuted ? "开启提示音" : "静音", onClick: (event) => { event.stopPropagation(); closeMenu(); void updatePrefsWithFeedback({ soundMuted: !prefs.soundMuted }, "提示音设置"); } }),
          el(doc, "button", { type: "button", title: "隐藏后可随时在外观与皮肤面板一键恢复", text: "暂时隐藏", onClick: (event) => { event.stopPropagation(); closeMenu(); void updatePrefsWithFeedback({ quickSwitcherMode: "hidden" }, "悬浮钮设置"); } }),
        ),
      );
    }

    function syncQuickOffset() {
      if (disposed || !shouldAnimate(() => doc)) return;
      let rightOffsetPx = 16;
      let topOffsetPx = 56;
      let viewWidth = 0;
      let viewHeight = 0;
      try {
        const win = doc.defaultView || globalThis;
        viewWidth = Number(win.innerWidth) || 0;
        viewHeight = Number(win.innerHeight) || 0;
        const compact = viewWidth > 0 && viewWidth <= 640;
        const minMargin = compact ? 10 : 16;
        rightOffsetPx = minMargin;
        if (viewWidth > 0) {
          for (const panel of doc.querySelectorAll(QUICK_PANEL_SELECTORS)) {
            const rect = panel.getBoundingClientRect?.();
            if (!rect || rect.width <= 0 || rect.height <= 0 || rect.right < viewWidth - 28) continue;
            if (rect.left > 160) {
              const candidate = Math.round(viewWidth - rect.left + (compact ? 10 : 14));
              if (candidate > rightOffsetPx && candidate < viewWidth - (compact ? 96 : 160)) {
                rightOffsetPx = candidate;
              }
            } else if (rect.height >= 120) {
              topOffsetPx = Math.max(topOffsetPx, Math.round(Math.max(52, rect.top + 54)));
            }
          }
          rightOffsetPx = Math.max(minMargin, Math.min(rightOffsetPx, Math.max(minMargin, viewWidth - 88)));
        }
        if (viewHeight > 0) {
          if (viewHeight <= 480) topOffsetPx = Math.min(topOffsetPx, 12);
          else topOffsetPx = Math.min(topOffsetPx, Math.max(12, viewHeight - 160));
        }
      } catch {}
      if (lastRightOffsetPx !== rightOffsetPx) {
        quickWrap.style.right = `${rightOffsetPx}px`;
        lastRightOffsetPx = rightOffsetPx;
      }
      if (lastTopOffsetPx !== topOffsetPx) {
        quickWrap.style.top = `${topOffsetPx}px`;
        lastTopOffsetPx = topOffsetPx;
      }
      if (viewWidth > 0) {
        const nextMaxW = `${Math.max(168, viewWidth - rightOffsetPx - 10)}px`;
        if (lastMenuMaxW !== nextMaxW) {
          menuEl.style.maxWidth = nextMaxW;
          noticeEl.style.maxWidth = nextMaxW;
          lastMenuMaxW = nextMaxW;
        }
      }
      if (viewHeight > 0) {
        const nextMaxH = `${Math.max(140, viewHeight - topOffsetPx - 48)}px`;
        if (lastMenuMaxH !== nextMaxH) {
          menuEl.style.maxHeight = nextMaxH;
          lastMenuMaxH = nextMaxH;
        }
      }
    }

    function sync() {
      if (disposed) return;
      const snap = runtime.getSnapshot();
      const skin = snap.effectiveSkin;
      const prefs = snap.preferences;
      const official = !skin || skin.id === OFFICIAL_SKIN_ID;
      const effect = official ? "none" : skin.ambient?.effect || "none";
      const intensity = skin?.ambient?.intensity ?? 50;
      const paused = snap.lowPower === true || !shouldAnimate(() => doc) || prefersReducedMotion();
      const wantsParticles = effect === "sakura" || effect === "snow" || effect === "stardust";

      if (effect === "scanlines" || effect === "aurora-glow") {
        particlesEl.replaceChildren();
        particlesEl.hidden = true;
        lastParticleKey = "none";
        overlayEl.hidden = false;
        overlayEl.setAttribute("data-effect", effect);
        setCssVar(overlayEl, "--ekdp-ambient-alpha", (0.04 + intensity / 1400).toFixed(3));
        setLayerPaused(overlayEl, paused);
      } else if (wantsParticles && !prefersReducedMotion()) {
        overlayEl.hidden = true;
        const bucket = Math.max(10, Math.round(intensity / 10) * 10);
        const key = `${effect}:${bucket}`;
        if (lastParticleKey !== key) {
          particlesEl.setAttribute("data-effect", effect);
          buildCssParticles(particlesEl, doc, effect, bucket);
          lastParticleKey = key;
        }
        setLayerPaused(particlesEl, paused);
      } else {
        overlayEl.hidden = true;
        particlesEl.replaceChildren();
        particlesEl.hidden = true;
        lastParticleKey = "none";
      }

      const stickerUrl = !official && skin?.sticker?.enabled
        ? snap.assetUrls?.get?.("sticker") || snap.assetUrls?.get?.(skin.sticker.blobId) || ""
        : "";
      if (stickerUrl) {
        if (stickerImg.src !== stickerUrl) stickerImg.src = stickerUrl;
        stickerImg.setAttribute("data-pos", skin.sticker.position || "bottom-right");
        stickerImg.style.width = `${skin.sticker.sizePx || 148}px`;
        stickerImg.style.height = "auto";
        stickerImg.style.opacity = String((skin.sticker.opacity ?? 88) / 100);
        stickerImg.hidden = false;
      } else {
        stickerImg.hidden = true;
      }

      const showQuick = prefs.quickSwitcherMode === "always" || (prefs.quickSwitcherMode === "auto" && !official);
      quickWrap.hidden = !showQuick && !noticeActive;
      pillBtn.hidden = !showQuick;
      if (!showQuick) {
        closeMenu();
        if (noticeActive && shouldAnimate(() => doc)) syncQuickOffset();
        return;
      }
      const scheme = snap.effectiveScheme || snap.scheme || "light";
      if (host.dataset.ekdpScheme !== scheme) host.dataset.ekdpScheme = scheme;
      if (shouldAnimate(() => doc)) {
        observeQuickPanels();
        syncQuickOffset();
      }
      const accent = skin?.palette?.[scheme]?.accent || "#1783ff";
      const skinName = skin?.name || "官方原版";
      const collapsed = Boolean(prefs.quickSwitcherCollapsed);
      const key = `${skin?.id || OFFICIAL_SKIN_ID}|${skinName}|${accent}|${collapsed ? 1 : 0}`;
      if (lastPillKey !== key) {
        lastPillKey = key;
        pillDot.style.background = accent;
        pillLabel.hidden = collapsed;
        pillLabel.textContent = collapsed ? "" : skinName;
        pillBtn.className = collapsed ? "ekdp-skin-quick-pill is-dot" : "ekdp-skin-quick-pill";
        pillBtn.title = collapsed ? `当前皮肤：${skinName}（点击切换）` : "点击快速切换皮肤或打开皮肤中心";
      }
      if (menuOpen) renderQuickMenu();
    }

    function observeQuickPanels() {
      if (!resizeObserver) return;
      // Own bookkeeping: ResizeObserver exposes no target list, so pruned
      // entries must be tracked here or removed panels accumulate forever.
      for (const panel of [...observedPanels]) {
        if (!panel.isConnected || !panel.matches?.(QUICK_PANEL_SELECTORS)) {
          resizeObserver.unobserve(panel);
          observedPanels.delete(panel);
        }
      }
      for (const panel of doc.querySelectorAll(QUICK_PANEL_SELECTORS)) {
        if (!observedPanels.has(panel)) {
          resizeObserver.observe(panel);
          observedPanels.add(panel);
        }
      }
    }

    const onResize = () => {
      if (resizeRaf !== null || disposed || !shouldAnimate(() => doc)) return;
      if (typeof globalThis.requestAnimationFrame === "function") {
        resizeRaf = globalThis.requestAnimationFrame(() => { resizeRaf = null; observeQuickPanels(); syncQuickOffset(); });
      } else {
        resizeRaf = setTimeout(() => { resizeRaf = null; observeQuickPanels(); syncQuickOffset(); }, 0);
      }
    };
    // Event-driven panel tracking: any pointer press, focus shift, popover
    // dismissal or resize re-measures the bounded panel subscription. Panels can
    // only mount through user interaction or host layout events, so no
    // full-subtree MutationObserver is needed.
    const onActivity = () => sync();
    const onFocusShift = (event) => {
      if (quickWrap.contains?.(event?.target)) return;
      onResize();
    };
    const onDocPointerDown = (event) => {
      if (quickWrap.contains?.(event?.target)) return;
      if (menuOpen) closeMenu();
      onResize();
    };
    const onKeyDown = (event) => { if (menuOpen && event?.key === "Escape") closeMenu(); };
    const onDismissPopovers = (event) => {
      if (menuOpen && event?.detail?.source !== "tweaks-quick-switcher") closeMenu();
      observeQuickPanels();
      onResize();
    };

    noticeEl.addEventListener("click", (event) => {
      event.stopPropagation();
      hideNotice();
    });
    pillBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      menuOpen = !menuOpen;
      menuEl.hidden = !menuOpen;
      pillBtn.setAttribute("aria-expanded", menuOpen ? "true" : "false");
      element.dataset.ekdpLayer = menuOpen ? "popover" : "ambient";
      if (menuOpen) {
        globalThis.dispatchEvent?.(new CustomEvent("ekd:dismiss-popovers", { detail: { source: "tweaks-quick-switcher" } }));
        syncQuickOffset();
        renderQuickMenu({ force: true });
      } else {
        lastMenuKey = "";
      }
    });
    doc.addEventListener?.("pointerdown", onDocPointerDown, true);
    doc.addEventListener?.("click", onDocPointerDown);
    doc.addEventListener?.("keydown", onKeyDown);
    doc.addEventListener?.("visibilitychange", onActivity);
    doc.addEventListener?.("focusin", onFocusShift);
    doc.addEventListener?.("focusout", onFocusShift);
    doc.defaultView?.addEventListener?.("focus", onActivity);
    doc.defaultView?.addEventListener?.("blur", onActivity);
    globalThis.addEventListener?.("ekd:dismiss-popovers", onDismissPopovers);
    globalThis.addEventListener?.("resize", onResize);
    const stopMotion = watchMotionPreference(onActivity);
    const ResizeObserverClass = (doc.defaultView || globalThis).ResizeObserver;
    if (typeof ResizeObserverClass === "function") resizeObserver = new ResizeObserverClass(onResize);
    const unsubscribe = runtime.subscribe(sync);
    sync();

    return () => {
      disposed = true;
      if (noticeTimer) {
        clearTimeout(noticeTimer);
        noticeTimer = null;
      }
      if (resizeRaf !== null) {
        globalThis.cancelAnimationFrame?.(resizeRaf);
        clearTimeout(resizeRaf);
      }
      unsubscribe();
      stopMotion();
      resizeObserver?.disconnect();
      observedPanels.clear();
      doc.removeEventListener?.("pointerdown", onDocPointerDown, true);
      doc.removeEventListener?.("click", onDocPointerDown);
      doc.removeEventListener?.("keydown", onKeyDown);
      doc.removeEventListener?.("visibilitychange", onActivity);
      doc.removeEventListener?.("focusin", onFocusShift);
      doc.removeEventListener?.("focusout", onFocusShift);
      doc.defaultView?.removeEventListener?.("focus", onActivity);
      doc.defaultView?.removeEventListener?.("blur", onActivity);
      globalThis.removeEventListener?.("ekd:dismiss-popovers", onDismissPopovers);
      globalThis.removeEventListener?.("resize", onResize);
      host.remove();
    };
  };
}

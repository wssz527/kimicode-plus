import floatingCss from "../styles/floating.css";
import { OFFICIAL_SKIN_ID } from "../model/skin-schema.js";
import { el, prefersReducedMotion, safeQueryFirst, setCssVar } from "../utils/dom.js";

const COMPOSER_FX_SELECTORS = Object.freeze([".composer-card", ".composer", '[data-ekds-region="composer"]']);
const QUICK_PANEL_SELECTORS = '.pt-shell, aside.session-info, [data-ekdp-skin-studio="1"]';

// Scoped pure-CSS Antigravity-style snowing composer overlay (zero canvas, zero backdrop-filter)
export function createComposerEffectManager(docProvider = () => globalThis.document) {
  let fxEl = null;
  let mountedHost = null;
  let activeEffect = "none";

  function buildSnowFlakes(container, doc) {
    container.replaceChildren();
    // Three atmospheric depth planes floating in pure clear air (zero horizontal bar/box):
    // 9 far micro-motes, 8 mid crystals, 5 near glints
    const planes = [
      { cls: "is-far", count: 9, minSize: 1.4, maxSize: 1.9, minDur: 10.5, maxDur: 14.5, minOp: 0.22, maxOp: 0.36, amp: 8 },
      { cls: "is-mid", count: 8, minSize: 2.0, maxSize: 2.6, minDur: 7.4, maxDur: 10.2, minOp: 0.38, maxOp: 0.58, amp: 14 },
      { cls: "is-near", count: 5, minSize: 2.7, maxSize: 3.4, minDur: 5.4, maxDur: 7.2, minOp: 0.58, maxOp: 0.82, amp: 18 },
    ];
    let idx = 0;
    for (const p of planes) {
      for (let i = 0; i < p.count; i += 1, idx += 1) {
        const u1 = seededUnit(idx * 13 + 3);
        const u2 = seededUnit(idx * 13 + 7);
        const u3 = seededUnit(idx * 13 + 11);
        const u4 = seededUnit(idx * 13 + 17);
        const flake = doc.createElement("span");
        flake.className = `ekdp-cfx-flake ${p.cls}`;
        const dur = (p.minDur + u2 * (p.maxDur - p.minDur)).toFixed(2);
        const swayA = Math.round((u4 - 0.5) * 2 * p.amp);
        const swayB = Math.round((0.5 - u1) * 1.6 * p.amp);
        const drift = Math.round((u3 - 0.5) * 1.4 * p.amp);
        setCssVar(flake, "--cfx-x", `${(u1 * 94 + 3).toFixed(1)}%`);
        setCssVar(flake, "--cfx-s", `${(p.minSize + u4 * (p.maxSize - p.minSize)).toFixed(1)}px`);
        setCssVar(flake, "--cfx-d", `${dur}s`);
        setCssVar(flake, "--cfx-delay", `${(-u3 * Number(dur)).toFixed(2)}s`);
        setCssVar(flake, "--cfx-sway-a", `${swayA}px`);
        setCssVar(flake, "--cfx-sway-b", `${swayB}px`);
        setCssVar(flake, "--cfx-drift", `${drift}px`);
        setCssVar(flake, "--cfx-o", (p.minOp + u4 * (p.maxOp - p.minOp)).toFixed(2));
        container.append(flake);
      }
    }
  }

  function remove() {
    if (fxEl) {
      fxEl.remove?.();
      fxEl = null;
    }
    mountedHost = null;
    activeEffect = "none";
    const doc = docProvider();
    if (doc?.querySelectorAll) {
      try {
        for (const stale of doc.querySelectorAll("[data-ekdp-composer-fx]")) stale.remove?.();
      } catch {}
    }
  }

  function sync(effect) {
    const doc = docProvider();
    if (!doc?.body || effect !== "snow") {
      remove();
      return;
    }
    const hit = safeQueryFirst(doc, COMPOSER_FX_SELECTORS);
    const host = hit?.element;
    if (!host) return;
    const paused = Boolean(doc.hidden || prefersReducedMotion());
    if (fxEl && fxEl.isConnected && mountedHost === host && activeEffect === effect) {
      fxEl.dataset.paused = paused ? "1" : "0";
      return;
    }
    remove();
    const layer = el(doc, "div", { "data-ekdp-composer-fx": "snow", "aria-hidden": "true" });
    layer.dataset.paused = paused ? "1" : "0";
    buildSnowFlakes(layer, doc);
    if (host.firstChild) host.insertBefore(layer, host.firstChild);
    else host.append(layer);
    fxEl = layer;
    mountedHost = host;
    activeEffect = effect;
  }

  return { sync, remove };
}

export function createBackdropManager(docProvider = () => globalThis.document) {
  let backdropEl = null;

  function sync(active) {
    const doc = docProvider();
    if (!doc?.body) return;
    if (!active) {
      remove();
      return;
    }
    if (backdropEl && backdropEl.isConnected && backdropEl.parentNode === doc.body) {
      return;
    }
    remove();
    const root = el(doc, "div", { "data-ekdp-skin-backdrop": "1", "aria-hidden": "true" },
      el(doc, "div", { "data-ekdp-skin-backdrop-media": "1" }),
      el(doc, "div", { "data-ekdp-skin-backdrop-scrim": "1" }),
    );
    if (doc.body.firstChild) {
      doc.body.insertBefore(root, doc.body.firstChild);
    } else {
      doc.body.append(root);
    }
    backdropEl = root;
  }

  function remove() {
    if (backdropEl) {
      backdropEl.remove?.();
      backdropEl = null;
    }
    const doc = docProvider();
    if (doc?.querySelectorAll) {
      try {
        for (const stale of doc.querySelectorAll('[data-ekdp-skin-backdrop="1"]')) {
          stale.remove?.();
        }
      } catch {
        // ignore synthetic document errors
      }
    }
  }

  return { sync, remove };
}

function seededUnit(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function buildCssParticles(container, doc, effect, intensity) {
  container.replaceChildren();
  const baseCount = effect === "stardust" ? 18 : (effect === "sakura" ? 14 : 16);
  const count = Math.max(6, Math.min(20, Math.round((baseCount * intensity) / 60)));
  const alphaScale = 0.42 + (intensity / 100) * 0.48;

  for (let i = 0; i < count; i += 1) {
    const u1 = seededUnit(i * 7 + 1);
    const u2 = seededUnit(i * 7 + 2);
    const u3 = seededUnit(i * 7 + 3);
    const u4 = seededUnit(i * 7 + 4);
    const u5 = seededUnit(i * 7 + 5);

    const p = doc.createElement("span");
    p.className = `ekdp-skin-particle is-${effect}`;
    const durationSec = effect === "stardust"
      ? (14 + u2 * 12).toFixed(2)
      : (effect === "sakura" ? (11 + u2 * 10).toFixed(2) : (10 + u2 * 9).toFixed(2));
    const driftPx = effect === "sakura" ? Math.round(-45 - u4 * 90) : Math.round((u4 - 0.5) * 70);
    const sizePx = effect === "sakura"
      ? (6 + u5 * 5).toFixed(1)
      : (effect === "snow" ? (3 + u5 * 3.5).toFixed(1) : (2.4 + u5 * 3.2).toFixed(1));

    p.style.left = `${(u1 * 96 + 2).toFixed(2)}%`;
    setCssVar(p, "--ekdp-p-dur", `${durationSec}s`);
    setCssVar(p, "--ekdp-p-delay", `${(-u3 * Number(durationSec)).toFixed(2)}s`);
    setCssVar(p, "--ekdp-p-drift", `${driftPx}px`);
    setCssVar(p, "--ekdp-p-size", `${sizePx}px`);
    setCssVar(p, "--ekdp-p-opacity", ((0.28 + u5 * 0.44) * alphaScale).toFixed(3));
    container.append(p);
  }
}

export function createFloatingSkinRenderer(runtime) {
  return function renderFloatingLayer(element) {
    const doc = element.ownerDocument || globalThis.document;
    if (!doc) return () => {};

    Object.assign(element.style, { pointerEvents: "none", position: "fixed", inset: "0" });
    if (element.dataset) element.dataset.ekdpLayer = "ambient";

    const styleEl = el(doc, "style", { text: floatingCss });
    const particlesEl = el(doc, "div", { class: "ekdp-skin-particles", "data-ekdp-skin-particles": "1", "aria-hidden": "true", hidden: true });
    const overlayEl = el(doc, "div", { class: "ekdp-skin-ambient-overlay", "aria-hidden": "true", hidden: true });
    const stickerImg = el(doc, "img", { class: "ekdp-skin-sticker", alt: "", "aria-hidden": "true", hidden: true });

    const pillDot = el(doc, "span", { class: "ekdp-skin-quick-swatch" });
    const pillLabel = el(doc, "span");
    const pillBtn = el(doc, "button", { type: "button", class: "ekdp-skin-quick-pill" }, pillDot, pillLabel);
    const menuEl = el(doc, "div", { class: "ekdp-skin-quick-menu", hidden: true });
    const quickWrap = el(doc, "div", { class: "ekdp-skin-quick-wrap", "data-ekdp-skin-quick-switcher": "1", "data-ekdp-chat-only": "1", hidden: true }, pillBtn, menuEl);
    const host = el(doc, "div", { class: "ekdp-skin-floating" }, styleEl, particlesEl, overlayEl, stickerImg, quickWrap);
    element.replaceChildren(host);

    let menuOpen = false;
    let disposed = false;
    let lastParticleKey = "";
    let lastPillKey = "";
    let lastRightOffsetPx = -1;
    let resizeRaf = null;
    let resizeObserver = null;
    let panelObserver = null;
    let observedPanels = new Set();

    function closeMenu() {
      if (!menuOpen) return;
      menuOpen = false;
      menuEl.hidden = true;
      if (element.dataset) element.dataset.ekdpLayer = "ambient";
    }

    function renderQuickMenu() {
      const snap = runtime.getSnapshot();
      const active = snap.effectiveSkin;
      const prefs = snap.preferences;
      const scheme = snap.scheme === "dark" ? "dark" : "light";
      const allSkins = runtime.getAllSkins();
      const favSet = new Set(prefs.favoriteSkinIds || []);
      const ordered = [
        ...allSkins.filter((s) => s.id === OFFICIAL_SKIN_ID),
        ...allSkins.filter((s) => s.id !== OFFICIAL_SKIN_ID && favSet.has(s.id)),
        ...allSkins.filter((s) => s.id !== OFFICIAL_SKIN_ID && !favSet.has(s.id)),
      ].slice(0, 12);

      const list = el(doc, "div", { class: "ekdp-skin-quick-list" });
      for (const skin of ordered) {
        const tagText = skin.id === OFFICIAL_SKIN_ID ? "原版" : (skin.tier === "showcase" ? "高定" : (skin.tier === "custom" ? "自建" : "轻量"));
        const btn = el(doc, "button", {
          type: "button",
          class: "ekdp-skin-quick-item" + (skin.id === active.id ? " is-active" : ""),
          onClick: (e) => {
            e.stopPropagation();
            void runtime.selectSkin(skin.id);
            closeMenu();
          },
        },
          el(doc, "span", { class: "ekdp-skin-quick-swatch", style: { background: skin.palette?.[scheme]?.accent || "#1783ff" } }),
          el(doc, "span", { class: "ekdp-skin-quick-item__name", text: skin.name }),
          el(doc, "span", { class: "ekdp-skin-quick-item__tag", text: tagText }),
        );
        list.append(btn);
      }

      const head = el(doc, "div", { class: "ekdp-skin-quick-menu__head" },
        el(doc, "span", { text: "快捷换肤" }),
        el(doc, "button", { type: "button", class: "ekdp-skin-quick-close", text: "收起", onClick: (e) => { e.stopPropagation(); closeMenu(); } }),
      );

      const foot = el(doc, "div", { class: "ekdp-skin-quick-foot" },
        el(doc, "button", { type: "button", text: "打开皮肤中心", onClick: (e) => { e.stopPropagation(); closeMenu(); runtime.openStudio("gallery"); } }),
        el(doc, "button", { type: "button", text: prefs.quickSwitcherCollapsed ? "展开胶囊" : "收成圆点", onClick: (e) => { e.stopPropagation(); closeMenu(); void runtime.updatePreferences({ quickSwitcherCollapsed: !prefs.quickSwitcherCollapsed }); } }),
        el(doc, "button", { type: "button", text: prefs.soundMuted ? "开启提示音" : "静音", onClick: (e) => { e.stopPropagation(); void runtime.updatePreferences({ soundMuted: !prefs.soundMuted }); } }),
        el(doc, "button", { type: "button", title: "隐藏后可随时在「外观与皮肤」顶部、排版设置或插件设置页一键恢复", text: "暂时隐藏", onClick: (e) => { e.stopPropagation(); closeMenu(); void runtime.updatePreferences({ quickSwitcherMode: "hidden" }); } }),
      );

      menuEl.replaceChildren(head, list, foot);
    }

    function syncQuickOffset() {
      let rightOffsetPx = 16;
      try {
        const winWidth = Number((doc.defaultView || globalThis).innerWidth) || 0;
        if (winWidth > 0 && typeof doc.querySelectorAll === "function") {
          const panels = doc.querySelectorAll(QUICK_PANEL_SELECTORS);
          for (const panel of panels) {
            if (typeof panel.getBoundingClientRect !== "function") continue;
            const rect = panel.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0 && rect.right >= winWidth - 28 && rect.left > 160) {
              const candidate = Math.round(winWidth - rect.left + 14);
              if (candidate > rightOffsetPx && candidate < winWidth - 160) rightOffsetPx = candidate;
            }
          }
        }
      } catch {}
      if (lastRightOffsetPx !== rightOffsetPx) {
        quickWrap.style.right = `${rightOffsetPx}px`;
        lastRightOffsetPx = rightOffsetPx;
      }
    }

    function sync() {
      if (disposed) return;
      const snap = runtime.getSnapshot();
      const skin = snap.effectiveSkin;
      const prefs = snap.preferences;
      const isOfficial = !skin || skin.id === OFFICIAL_SKIN_ID;

      const eff = isOfficial ? "none" : (skin.ambient?.effect || "none");
      const intensity = skin?.ambient?.intensity ?? 50;
      const wantsParticles = eff === "sakura" || eff === "snow" || eff === "stardust";
      const reduced = prefersReducedMotion();
      const paused = Boolean(doc.hidden || reduced);

      if (eff === "scanlines" || eff === "aurora-glow") {
        if (lastParticleKey !== "none") { particlesEl.replaceChildren(); lastParticleKey = "none"; }
        particlesEl.hidden = true;
        overlayEl.setAttribute("data-effect", eff);
        setCssVar(overlayEl, "--ekdp-ambient-alpha", (0.04 + (intensity / 100) * 0.14).toFixed(3));
        overlayEl.hidden = false;
      } else if (wantsParticles && !reduced) {
        overlayEl.hidden = true;
        const bucket = Math.max(10, Math.round(intensity / 10) * 10);
        const nextParticleKey = `${eff}:${bucket}`;
        if (lastParticleKey !== nextParticleKey) {
          particlesEl.setAttribute("data-effect", eff);
          buildCssParticles(particlesEl, doc, eff, bucket);
          lastParticleKey = nextParticleKey;
        }
        particlesEl.dataset.paused = paused ? "1" : "0";
        particlesEl.hidden = false;
      } else {
        overlayEl.hidden = true;
        if (lastParticleKey !== "none") { particlesEl.replaceChildren(); lastParticleKey = "none"; }
        particlesEl.hidden = true;
      }

      const stickerUrl = !isOfficial && skin?.sticker?.enabled
        ? (snap.assetUrls?.get?.("sticker") || snap.assetUrls?.get?.(skin.sticker.blobId) || "")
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

      const showQuick = prefs.quickSwitcherMode === "always" || (prefs.quickSwitcherMode === "auto" && !isOfficial);
      quickWrap.hidden = !showQuick;
      if (!showQuick) {
        closeMenu();
        return;
      }

      const scheme = snap.effectiveScheme || (snap.scheme === "dark" ? "dark" : "light");
      if (host.dataset.ekdpScheme !== scheme) host.dataset.ekdpScheme = scheme;
      observeQuickPanels();
      syncQuickOffset();

      const accent = skin?.palette?.[scheme]?.accent || "#1783ff";
      const skinName = skin?.name || "官方原版";
      const collapsed = Boolean(prefs.quickSwitcherCollapsed);
      const nextPillKey = `${skin?.id || OFFICIAL_SKIN_ID}|${skinName}|${accent}|${collapsed ? "1" : "0"}`;
      if (lastPillKey !== nextPillKey) {
        lastPillKey = nextPillKey;
        pillDot.style.background = accent;
        pillLabel.hidden = collapsed;
        pillLabel.textContent = collapsed ? "" : skinName;
        pillBtn.className = collapsed ? "ekdp-skin-quick-pill is-dot" : "ekdp-skin-quick-pill";
        pillBtn.title = collapsed ? `当前皮肤：${skinName}（点击切换）` : "点击快速切换皮肤或打开皮肤中心";
      }
      if (menuOpen) renderQuickMenu();
    }

    pillBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      menuEl.hidden = !menuOpen;
      if (element.dataset) element.dataset.ekdpLayer = menuOpen ? "popover" : "ambient";
      if (menuOpen) {
        globalThis.dispatchEvent?.(new CustomEvent("ekd:dismiss-popovers", { detail: { source: "tweaks-quick-switcher" } }));
        renderQuickMenu();
      }
    });

    const onDocPointerDown = (e) => {
      if (menuOpen && !quickWrap.contains?.(e.target)) closeMenu();
    };
    const onKeyDown = (e) => {
      if (menuOpen && e?.key === "Escape") closeMenu();
    };
    const onDismissPopovers = (e) => {
      if (menuOpen && e?.detail?.source !== "tweaks-quick-switcher") closeMenu();
      onResize();
    };
    const onVisibility = () => sync();
    function observeQuickPanels() {
      if (!resizeObserver) return;
      try {
        for (const panel of doc.querySelectorAll(QUICK_PANEL_SELECTORS)) {
          if (!panel || observedPanels.has(panel)) continue;
          resizeObserver.observe(panel);
          observedPanels.add(panel);
        }
      } catch {}
    }
    function observeQuickContainer() {
      if (!panelObserver || !doc.documentElement) return;
      try {
        panelObserver.observe(doc.documentElement, { childList: true, subtree: true });
      } catch {}
    }
    const onResize = () => {
      if (resizeRaf !== null) return;
      if (typeof globalThis.requestAnimationFrame === "function") {
        resizeRaf = globalThis.requestAnimationFrame(() => { resizeRaf = null; syncQuickOffset(); });
      } else {
        syncQuickOffset();
      }
    };

    doc.addEventListener?.("pointerdown", onDocPointerDown, true);
    doc.addEventListener?.("click", onDocPointerDown);
    doc.addEventListener?.("keydown", onKeyDown);
    doc.addEventListener?.("visibilitychange", onVisibility);
    globalThis.addEventListener?.("ekd:dismiss-popovers", onDismissPopovers);
    globalThis.addEventListener?.("resize", onResize);
    const ResizeObserverClass = (doc.defaultView || globalThis).ResizeObserver;
    if (typeof ResizeObserverClass === "function") {
      resizeObserver = new ResizeObserverClass(onResize);
    }
    const MutationObserverClass = (doc.defaultView || globalThis).MutationObserver;
    if (typeof MutationObserverClass === "function") {
      panelObserver = new MutationObserverClass(() => { observeQuickPanels(); onResize(); });
      observeQuickContainer();
    }
    const unsubscribe = runtime.subscribe(sync);
    sync();

    return () => {
      disposed = true;
      if (resizeRaf !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(resizeRaf);
        resizeRaf = null;
      }
      unsubscribe();
      doc.removeEventListener?.("pointerdown", onDocPointerDown, true);
      doc.removeEventListener?.("click", onDocPointerDown);
      doc.removeEventListener?.("keydown", onKeyDown);
      doc.removeEventListener?.("visibilitychange", onVisibility);
      globalThis.removeEventListener?.("ekd:dismiss-popovers", onDismissPopovers);
      globalThis.removeEventListener?.("resize", onResize);
      resizeObserver?.disconnect();
      panelObserver?.disconnect();
      observedPanels.clear();
      host.remove();
    };
  };
}

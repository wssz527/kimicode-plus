import { OFFICIAL_SKIN_ID } from "../../model/skin-schema.js";
import { el } from "../../utils/dom.js";
import { createSkinThumb } from "../skin-thumb.js";

const FILTER_OPTIONS = Object.freeze([
  { id: "all", label: "全部" },
  { id: "showcase", label: "氛围高定" },
  { id: "simple", label: "轻量护眼" },
  { id: "custom", label: "我的皮肤" },
  { id: "favorites", label: "收藏" },
]);

export function createGalleryView({ doc, runtime, onNavigate, onShareSkin, onExportSkin, onPickPhoto }) {
  let activeFilter = "all";
  let searchQuery = "";
  let lastOrderKey = "";
  const cardMap = new Map(); // skinId -> card handle

  // 1) First-time plain-Chinese onboarding banner (dismissible & persisted)
  const onboardingDismissBtn = el(doc, "button", {
    type: "button",
    class: "ekds-link-btn",
    text: "知道了",
    onClick: () => void runtime.updatePreferences({ dismissedOnboarding: true }),
  });
  const onboardingBanner = el(doc, "div", { class: "ekds-onboarding", "data-ekdp-onboarding": "1" },
    el(doc, "div", { class: "ekds-onboarding__text" },
      el(doc, "strong", { text: "3 秒上手换肤：" }),
      "点卡片秒换皮 · 拖一张图片进来自动配色 · 点「导入」直接用社区主题，随时可一键恢复官方。",
    ),
    onboardingDismissBtn,
  );

  // 2) Filter chips + quick action buttons
  const filterBtns = new Map();
  const filterBar = el(doc, "div", { class: "ekds-filter-bar", role: "tablist" });
  for (const item of FILTER_OPTIONS) {
    const btn = el(doc, "button", {
      type: "button",
      class: "ekds-chip" + (item.id === activeFilter ? " is-active" : ""),
      role: "tab",
      "aria-selected": item.id === activeFilter ? "true" : "false",
      "data-filter-id": item.id,
      text: item.label,
      onClick: () => {
        if (activeFilter === item.id) return;
        activeFilter = item.id;
        for (const [id, b] of filterBtns) {
          const on = id === activeFilter;
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        }
        applyVisibilityFilter(runtime.getSnapshot());
      },
    });
    filterBtns.set(item.id, btn);
    filterBar.append(btn);
  }

  const searchInput = el(doc, "input", {
    type: "search",
    class: "ekds-search",
    placeholder: "搜索皮肤名称或风格…",
    "aria-label": "搜索皮肤",
    onInput: (e) => {
      searchQuery = String(e.target?.value || "").trim().toLowerCase();
      applyVisibilityFilter(runtime.getSnapshot());
    },
  });

  const createBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-primary",
    "data-ekdp-open-view": "studio",
    text: "+ 制作",
    onClick: () => onNavigate("studio", { mode: "create" }),
  });
  const importBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    "data-ekdp-open-view": "import",
    text: "导入",
    onClick: () => onNavigate("import"),
  });
  const layoutBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    "data-ekdp-open-view": "layout",
    text: "排版",
    onClick: () => onNavigate("layout"),
  });

  const toolbar = el(doc, "div", { class: "ekds-toolbar" },
    searchInput,
    el(doc, "div", { class: "ekds-toolbar__actions" }, createBtn, importBtn, layoutBtn),
  );

  const snowBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm ekds-snow-btn",
    "data-ekdp-composer-snow-toggle": "1",
    text: "❄ 输入框落雪",
    title: "可独立开关的反重力风输入框落雪特效（适配任意皮肤与亮/暗模式）",
    onClick: () => {
      const cur = runtime.getSnapshot().preferences?.composerEffect === "snow";
      void runtime.updatePreferences({ composerEffect: cur ? "none" : "snow" });
    },
  });

  // 3) Compact one-photo drop / click strip + standalone composer snow toggle
  const photoStrip = el(doc, "button", {
    type: "button",
    class: "ekds-photo-strip",
    onClick: () => onPickPhoto(),
  },
    el(doc, "span", { class: "ekds-photo-strip__title", text: "一图生成专属皮肤" }),
    el(doc, "span", { class: "ekds-photo-strip__hint", text: "选图或直接拖入任意图片，自动取色并开启护眼底板" }),
  );
  const quickFeatureRow = el(doc, "div", { class: "ekds-feature-row" }, photoStrip, snowBtn);

  // 4) Persistent card grid + empty state
  const grid = el(doc, "div", { class: "ekds-grid" });
  const emptyState = el(doc, "div", { class: "ekds-empty", hidden: true },
    el(doc, "p", { text: "当前分类下还没有皮肤" }),
    el(doc, "button", {
      type: "button",
      class: "ekds-btn",
      text: "查看全部皮肤",
      onClick: () => {
        activeFilter = "all";
        searchQuery = "";
        searchInput.value = "";
        for (const [id, b] of filterBtns) {
          const on = id === "all";
          b.classList.toggle("is-active", on);
          b.setAttribute("aria-selected", on ? "true" : "false");
        }
        applyVisibilityFilter(runtime.getSnapshot());
      },
    }),
  );

  const root = el(doc, "div", { class: "ekds-view ekds-gallery-view", "data-ekdp-view": "gallery" },
    onboardingBanner,
    filterBar,
    toolbar,
    quickFeatureRow,
    grid,
    emptyState,
  );

  function createCardHandle(skin, scheme) {
    let currentSkin = skin;
    const thumb = createSkinThumb(doc, skin, scheme);

    const favBtn = el(doc, "button", {
      type: "button",
      class: "ekds-card__fav",
      title: "收藏皮肤",
      text: "☆",
      onClick: (e) => {
        e.stopPropagation();
        void runtime.toggleFavorite(currentSkin.id);
      },
    });
    const tierBadge = el(doc, "span", { class: "ekds-card__tier" });
    const activePill = el(doc, "span", { class: "ekds-card__active-pill", text: "使用中", hidden: true });
    const titleEl = el(doc, "strong", { class: "ekds-card__title" });
    const descEl = el(doc, "p", { class: "ekds-card__desc" });

    // In-place quick actions shown on the currently active card
    const editBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: "微调外观",
      onClick: (e) => {
        e.stopPropagation();
        onNavigate("studio", { mode: "edit", skin: currentSkin });
      },
    });
    const shareBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: "分享",
      onClick: (e) => {
        e.stopPropagation();
        onShareSkin(currentSkin);
      },
    });
    const exportBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: "导出",
      onClick: (e) => {
        e.stopPropagation();
        onExportSkin(currentSkin);
      },
    });
    const deleteBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn is-danger",
      text: "删除",
      hidden: true,
      onClick: (e) => {
        e.stopPropagation();
        if (!currentSkin.builtin) void runtime.deleteCustomSkin(currentSkin.id);
      },
    });
    const quickActions = el(doc, "div", { class: "ekds-card__actions", hidden: true }, editBtn, shareBtn, exportBtn, deleteBtn);

    const card = el(doc, "article", {
      class: "ekds-card",
      "data-skin-card": skin.id,
      tabIndex: 0,
      onClick: () => void runtime.selectSkin(currentSkin.id),
      onKeydown: (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          void runtime.selectSkin(currentSkin.id);
        }
      },
    },
      el(doc, "div", { class: "ekds-card__media" }, thumb.el, tierBadge, activePill, favBtn),
      el(doc, "div", { class: "ekds-card__body" }, titleEl, descEl, quickActions),
    );

    function update(nextSkin, { isActive, isFav, scheme: nextScheme }) {
      currentSkin = nextSkin;
      thumb.update(nextSkin, nextScheme);
      card.classList.toggle("is-active", isActive);
      activePill.hidden = !isActive;

      const tierText = nextSkin.id === OFFICIAL_SKIN_ID
        ? "官方"
        : (nextSkin.tier === "showcase" ? "高定" : (nextSkin.tier === "custom" ? "自建" : "轻量"));
      if (tierBadge.textContent !== tierText) tierBadge.textContent = tierText;
      if (titleEl.textContent !== nextSkin.name) titleEl.textContent = nextSkin.name;
      const descText = nextSkin.subtitle || "双击或点按立即应用这套配色";
      if (descEl.textContent !== descText) descEl.textContent = descText;

      favBtn.textContent = isFav ? "★" : "☆";
      favBtn.classList.toggle("is-fav", isFav);
      favBtn.hidden = nextSkin.id === OFFICIAL_SKIN_ID;

      const showActions = isActive && nextSkin.id !== OFFICIAL_SKIN_ID;
      quickActions.hidden = !showActions;
      deleteBtn.hidden = Boolean(nextSkin.builtin);
    }

    return {
      el: card,
      getSkin: () => currentSkin,
      update,
    };
  }

  function matchesFilter(skin, favSet) {
    if (activeFilter === "showcase" && skin.tier !== "showcase") return false;
    if (activeFilter === "simple" && skin.tier !== "simple") return false;
    if (activeFilter === "custom" && skin.tier !== "custom") return false;
    if (activeFilter === "favorites" && !favSet.has(skin.id)) return false;
    if (searchQuery) {
      const hay = `${skin.name} ${skin.subtitle} ${(skin.tags || []).join(" ")}`.toLowerCase();
      if (!hay.includes(searchQuery)) return false;
    }
    return true;
  }

  function applyVisibilityFilter(snap) {
    const favSet = new Set(snap.preferences?.favoriteSkinIds || []);
    let visibleCount = 0;
    for (const handle of cardMap.values()) {
      const visible = matchesFilter(handle.getSkin(), favSet);
      handle.el.hidden = !visible;
      if (visible) visibleCount += 1;
    }
    emptyState.hidden = visibleCount > 0;
  }

  function sync(snap) {
    onboardingBanner.hidden = Boolean(snap.preferences?.dismissedOnboarding);
    const snowOn = snap.preferences?.composerEffect === "snow";
    snowBtn.classList.toggle("is-active", snowOn);
    snowBtn.setAttribute("aria-pressed", snowOn ? "true" : "false");
    snowBtn.textContent = snowOn ? "❄ 落雪已开" : "❄ 输入框落雪";
    const allSkins = runtime.getAllSkins();
    const activeId = snap.effectiveSkin?.id || OFFICIAL_SKIN_ID;
    const favSet = new Set(snap.preferences?.favoriteSkinIds || []);
    const scheme = snap.scheme === "dark" ? "dark" : "light";

    // Reconcile persistent card map in O(N) without replaceChildren when skin list IDs unchanged
    const nextIdSet = new Set(allSkins.map((s) => s.id));
    for (const [id, handle] of cardMap.entries()) {
      if (!nextIdSet.has(id)) {
        handle.el.remove();
        cardMap.delete(id);
      }
    }

    const orderKey = allSkins.map((s) => s.id).join("|");
    const orderChanged = orderKey !== lastOrderKey;
    for (const skin of allSkins) {
      let handle = cardMap.get(skin.id);
      if (!handle) {
        handle = createCardHandle(skin, scheme);
        cardMap.set(skin.id, handle);
        grid.append(handle.el);
      } else if (orderChanged) {
        grid.append(handle.el);
      }
      handle.update(skin, {
        isActive: skin.id === activeId,
        isFav: favSet.has(skin.id),
        scheme,
      });
    }
    lastOrderKey = orderKey;
    applyVisibilityFilter(snap);
  }

  return { el: root, sync };
}

import { OFFICIAL_SKIN_ID } from "../../model/skin-schema.js";
import { el } from "../../utils/dom.js";
import { createSkinCompare } from "../skin-compare.js";
import { createSkinThumb } from "../skin-thumb.js";

const FILTER_OPTIONS = Object.freeze([
  { id: "all", label: "全部" },
  { id: "showcase", label: "氛围高定" },
  { id: "simple", label: "轻量护眼" },
  { id: "custom", label: "我的皮肤" },
  { id: "favorites", label: "收藏" },
]);

const PROCEDURAL_SEARCH_TERMS = Object.freeze({
  "aurora-glass": "极光 玻璃 弥散 流体 aurora",
  "sakura-dusk": "樱花 飘樱 暮光 樱色 绘境 sakura",
  "cyber-grid": "网格 赛博 霓虹 终端 极客 cyber grid",
  "warm-paper": "暖纸 书卷 纸张 纸感 paper",
  "retro-blue": "蓝银 复古 经典 蓝 retro blue",
});

const AMBIENT_SEARCH_TERMS = Object.freeze({
  sakura: "樱花 飘樱 落樱 粒子 sakura",
  snow: "落雪 雪花 飘雪 粒子 snow",
  stardust: "星尘 星星 闪烁 粒子 stardust",
  scanlines: "扫描线 复古 荧光 极客 scanlines",
  "aurora-glow": "极光 呼吸 辉光 光晕 aurora glow",
});

function buildSkinSearchIndex(skin) {
  const parts = [
    skin.name || "",
    skin.subtitle || "",
    skin.author || "",
    ...(Array.isArray(skin.tags) ? skin.tags : []),
    skin.id === OFFICIAL_SKIN_ID ? "官方 原版 默认" : (skin.tier === "showcase" ? "高定 氛围" : (skin.tier === "custom" ? "自建 自定义 我的" : "轻量 护眼")),
  ];
  const appearance = skin.appearance || "auto";
  if (appearance === "light") {
    parts.push("浅色 亮色 明色 固定 固定浅色 固定亮色 固定明色 固定明暗 light");
  } else if (appearance === "dark") {
    parts.push("深色 暗色 夜间 黑夜 暗黑 固定 固定深色 固定暗色 固定明暗 dark");
  } else {
    parts.push("自动 跟随系统 自适应 浅色 亮色 明色 深色 暗色 明暗 亮暗 双色 auto light dark");
  }

  const wpMode = skin.wallpaper?.mode || "none";
  if (wpMode === "blob") {
    parts.push("壁纸 自选壁纸 自定义壁纸 图片壁纸 图片 blob wallpaper");
  } else if (wpMode === "procedural") {
    const proc = skin.wallpaper?.procedural || "";
    parts.push(`壁纸 程序壁纸 背景 wallpaper procedural ${proc} ${PROCEDURAL_SEARCH_TERMS[proc] || ""}`);
  } else {
    parts.push("纯色 无图");
  }

  const effect = skin.ambient?.effect || "none";
  if (effect !== "none") {
    parts.push(`动效 特效 氛围 ambient ${effect} ${AMBIENT_SEARCH_TERMS[effect] || ""}`);
  }

  if (skin.sound?.enabled) {
    const preset = skin.sound?.preset || "";
    parts.push(`音效 提示音 声音 sound audio ${preset} ${preset === "retro-qq" ? "复古 蓝银 qq 清脆" : ""}`);
  }

  return parts.join(" ").toLowerCase();
}

function getPreviousSkin(snap, allSkins) {
  const activeId = snap.effectiveSkin?.id || OFFICIAL_SKIN_ID;
  const recentIds = Array.isArray(snap.preferences?.recentSkinIds) ? snap.preferences.recentSkinIds : [];
  const skinById = new Map(allSkins.map((s) => [s.id, s]));
  for (const id of recentIds) {
    if (id && id !== activeId && skinById.has(id)) return skinById.get(id);
  }
  return null;
}

export function createGalleryView({ doc, runtime, onNavigate, onShareSkin, onExportSkin, onPickPhoto, onToast }) {
  let activeFilter = "all";
  let searchQuery = "";
  let rawSearchQuery = "";
  let lastOrderKey = "";
  let revealTimer = null;
  let compareHandle = null;
  let lastCompareTargetId = "";
  const cardMap = new Map(); // skinId -> card handle

  function notifyToast(message, isError = false) {
    if (typeof onToast === "function") onToast(message, isError);
  }

  async function handleSelectSkin(skinId, skinName = "") {
    try {
      const res = await runtime.selectSkin(skinId);
      if (res && res.ok === false) {
        const label = skinName ? `「${skinName}」` : "该皮肤";
        const detail = res.error ? `（${res.error}）` : "";
        notifyToast(`已切换为${label}，但保存失败，仅临时生效${detail}`, true);
        return false;
      }
      return true;
    } catch (err) {
      notifyToast(err?.message || "切换皮肤失败", true);
      return false;
    }
  }

  async function handleUpdatePreferences(patch, label) {
    try {
      const res = await runtime.updatePreferences(patch);
      if (res && res.ok === false) {
        const detail = res.error ? `（${res.error}）` : "";
        notifyToast(`${label}保存失败，仅临时生效${detail}`, true);
      }
    } catch (err) {
      notifyToast(err?.message || `${label}失败`, true);
    }
  }

  function syncFilterTabs() {
    for (const [id, b] of filterBtns) {
      const on = id === activeFilter;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    }
  }

  // 1) First-time plain-Chinese onboarding banner (dismissible & persisted)
  const onboardingDismissBtn = el(doc, "button", {
    type: "button",
    class: "ekds-link-btn",
    text: "知道了",
    onClick: () => void handleUpdatePreferences({ dismissedOnboarding: true }, "引导状态"),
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
        syncFilterTabs();
        applyVisibilityFilter(runtime.getSnapshot());
      },
    });
    filterBtns.set(item.id, btn);
    filterBar.append(btn);
  }

  const searchInput = el(doc, "input", {
    type: "search",
    class: "ekds-search",
    placeholder: "搜索名称、标签、明暗、壁纸、动效或音效…",
    "aria-label": "搜索皮肤（支持名称、标签、明暗、壁纸、动效、音效）",
    onInput: (e) => {
      rawSearchQuery = String(e.target?.value || "").trim();
      searchQuery = rawSearchQuery.toLowerCase();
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
  const compareBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-compare-btn",
    "data-ekdp-compare-toggle": "1",
    "aria-expanded": "false",
    "aria-pressed": "false",
    text: "对比",
    onClick: () => {
      if (compareHandle) closeCompare({ restoreFocus: false });
      else openCompare();
    },
  });

  function syncCompareBtn() {
    const open = Boolean(compareHandle);
    compareBtn.classList.toggle("is-active", open);
    compareBtn.setAttribute("aria-expanded", open ? "true" : "false");
    compareBtn.setAttribute("aria-pressed", open ? "true" : "false");
    if (open && compareHandle.id) compareBtn.setAttribute("aria-controls", compareHandle.id);
    else compareBtn.removeAttribute("aria-controls");
  }

  function closeCompare({ restoreFocus = true } = {}) {
    if (!compareHandle) return;
    lastCompareTargetId = compareHandle.getSelectedTargetId?.() || lastCompareTargetId;
    compareHandle.dispose();
    compareHandle = null;
    syncCompareBtn();
    if (restoreFocus) compareBtn.focus?.();
  }

  function openCompare() {
    if (compareHandle) return;
    const snap = runtime.getSnapshot();
    const allSkins = runtime.getAllSkins();
    compareHandle = createSkinCompare({
      doc,
      snap,
      allSkins,
      initialTargetId: lastCompareTargetId,
      getThumbnail: (blobId) => runtime.getThumbnail?.(blobId),
      onApply: async (targetSkin) => {
        const applied = await handleSelectSkin(targetSkin.id, targetSkin.name);
        if (applied) notifyToast(`已应用「${targetSkin.name}」`);
        if (compareHandle) {
          compareHandle.sync(runtime.getSnapshot(), runtime.getAllSkins());
        }
        return applied;
      },
      onClose: () => closeCompare({ restoreFocus: true }),
    });
    root.insertBefore(compareHandle.el, grid);
    syncCompareBtn();
    compareHandle.focusInitial();
  }

  const toolbar = el(doc, "div", { class: "ekds-toolbar" },
    searchInput,
    el(doc, "div", { class: "ekds-toolbar__actions" }, createBtn, importBtn, layoutBtn, compareBtn),
  );

  const prevBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm ekds-prev-btn",
    "data-ekdp-prev-skin": "1",
    text: "↩ 上一套",
    title: "暂无可切回的上一套皮肤",
    disabled: true,
    onClick: () => {
      const prev = getPreviousSkin(runtime.getSnapshot(), runtime.getAllSkins());
      if (!prev) return;
      void handleSelectSkin(prev.id, prev.name);
    },
  });

  const snowBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm ekds-snow-btn",
    "data-ekdp-composer-snow-toggle": "1",
    text: "❄ 输入框落雪",
    title: "可独立开关的反重力风输入框落雪特效（适配任意皮肤与亮/暗模式）",
    onClick: () => {
      const cur = runtime.getSnapshot().preferences?.composerEffect === "snow";
      void handleUpdatePreferences({ composerEffect: cur ? "none" : "snow" }, "落雪特效");
    },
  });

  // 3) Compact one-photo drop / click strip + standalone composer snow toggle & previous skin switch
  const photoStrip = el(doc, "button", {
    type: "button",
    class: "ekds-photo-strip",
    onClick: () => onPickPhoto(),
  },
    el(doc, "span", { class: "ekds-photo-strip__title", text: "一图生成专属皮肤" }),
    el(doc, "span", { class: "ekds-photo-strip__hint", text: "选图或直接拖入任意图片，自动取色并开启护眼底板" }),
  );
  const featureActions = el(doc, "div", { class: "ekds-feature-actions" }, prevBtn, snowBtn);
  const quickFeatureRow = el(doc, "div", { class: "ekds-feature-row" }, photoStrip, featureActions);

  // 4) Persistent card grid + empty state
  const grid = el(doc, "div", { class: "ekds-grid" });
  const emptyText = el(doc, "p", { text: "当前分类下还没有皮肤" });
  const emptyClearSearchBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    text: "清空搜索",
    hidden: true,
    onClick: () => {
      rawSearchQuery = "";
      searchQuery = "";
      searchInput.value = "";
      applyVisibilityFilter(runtime.getSnapshot());
    },
  });
  const emptyResetBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    text: "查看全部皮肤",
    onClick: () => {
      activeFilter = "all";
      rawSearchQuery = "";
      searchQuery = "";
      searchInput.value = "";
      syncFilterTabs();
      applyVisibilityFilter(runtime.getSnapshot());
    },
  });
  const emptyState = el(doc, "div", { class: "ekds-empty", role: "status", "aria-live": "polite", hidden: true },
    emptyText,
    el(doc, "div", { class: "ekds-empty__actions" }, emptyClearSearchBtn, emptyResetBtn),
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
    let confirmingDelete = false;
    let deleting = false;
    const thumb = createSkinThumb(doc, skin, scheme, {
      getThumbnail: (blobId) => runtime.getThumbnail?.(blobId),
    });

    const favBtn = el(doc, "button", {
      type: "button",
      class: "ekds-card__fav",
      title: "收藏皮肤",
      "aria-pressed": "false",
      text: "☆",
      onClick: (e) => {
        e.stopPropagation();
        void (async () => {
          try {
            const res = await runtime.toggleFavorite(currentSkin.id);
            if (res && res.ok === false) {
              const detail = res.error ? `（${res.error}）` : "";
              notifyToast(`「${currentSkin.name}」收藏状态保存失败，仅临时生效${detail}`, true);
            }
          } catch (err) {
            notifyToast(err?.message || "更新收藏失败", true);
          }
        })();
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
    const confirmLabel = el(doc, "span", { class: "ekds-card__confirm-text", text: "确定删除？" });
    const confirmDeleteBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn is-danger is-confirm",
      text: "确认删除",
      onClick: (e) => {
        e.stopPropagation();
        if (currentSkin.builtin || deleting) return;
        const targetId = currentSkin.id;
        const targetName = currentSkin.name;
        deleting = true;
        syncDeleteConfirmUi();
        void (async () => {
          try {
            await runtime.deleteCustomSkin(targetId);
            confirmingDelete = false;
            deleting = false;
            syncDeleteConfirmUi();
            notifyToast(`已删除「${targetName}」`);
          } catch (err) {
            deleting = false;
            confirmingDelete = false;
            syncDeleteConfirmUi();
            notifyToast(err?.message || `删除「${targetName}」失败`, true);
          }
        })();
      },
    });
    const cancelDeleteBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: "取消",
      onClick: (e) => {
        e.stopPropagation();
        if (deleting) return;
        confirmingDelete = false;
        syncDeleteConfirmUi();
        deleteBtn.focus?.();
      },
    });
    const confirmWrap = el(doc, "div", {
      class: "ekds-card__confirm",
      hidden: true,
      onKeydown: (e) => {
        if (e.key === "Escape" && confirmingDelete && !deleting) {
          e.preventDefault();
          e.stopPropagation();
          confirmingDelete = false;
          syncDeleteConfirmUi();
          deleteBtn.focus?.();
        }
      },
    }, confirmLabel, confirmDeleteBtn, cancelDeleteBtn);

    const deleteBtn = el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn is-danger",
      text: "删除",
      hidden: true,
      onClick: (e) => {
        e.stopPropagation();
        if (currentSkin.builtin) return;
        confirmingDelete = true;
        syncDeleteConfirmUi();
        cancelDeleteBtn.focus?.();
      },
    });
    const normalActionRow = el(doc, "div", { class: "ekds-card__action-row" }, editBtn, shareBtn, exportBtn, deleteBtn);
    const quickActions = el(doc, "div", { class: "ekds-card__actions", hidden: true }, normalActionRow, confirmWrap);

    function syncDeleteConfirmUi() {
      normalActionRow.hidden = confirmingDelete;
      confirmWrap.hidden = !confirmingDelete;
      deleteBtn.setAttribute("aria-expanded", confirmingDelete ? "true" : "false");
      confirmDeleteBtn.disabled = deleting;
      cancelDeleteBtn.disabled = deleting;
      confirmDeleteBtn.textContent = deleting ? "删除中…" : "确认删除";
    }

    const card = el(doc, "article", {
      class: "ekds-card",
      "data-skin-card": skin.id,
      tabIndex: 0,
      onClick: (e) => {
        if (e.target !== card && e.target?.closest?.("button, input, select, textarea, a")) return;
        void handleSelectSkin(currentSkin.id, currentSkin.name);
      },
      onKeydown: (e) => {
        if (e.target !== card) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          void handleSelectSkin(currentSkin.id, currentSkin.name);
        }
      },
    },
      el(doc, "div", { class: "ekds-card__media" }, thumb.el, tierBadge, activePill, favBtn),
      el(doc, "div", { class: "ekds-card__body" }, titleEl, descEl, quickActions),
    );

    function update(nextSkin, { isActive, isFav, scheme: nextScheme }) {
      const skinChanged = currentSkin?.id !== nextSkin.id;
      currentSkin = nextSkin;
      thumb.update(nextSkin, nextScheme);
      card.classList.toggle("is-active", isActive);
      if (isActive) card.setAttribute("aria-current", "true");
      else card.removeAttribute("aria-current");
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
      favBtn.setAttribute("aria-pressed", isFav ? "true" : "false");
      favBtn.setAttribute("aria-label", isFav ? `取消收藏 ${nextSkin.name}` : `收藏 ${nextSkin.name}`);
      favBtn.title = isFav ? "取消收藏" : "收藏皮肤";
      favBtn.hidden = nextSkin.id === OFFICIAL_SKIN_ID;

      editBtn.setAttribute("aria-label", `微调 ${nextSkin.name} 外观`);
      shareBtn.setAttribute("aria-label", `分享 ${nextSkin.name}`);
      exportBtn.setAttribute("aria-label", `导出 ${nextSkin.name}`);
      deleteBtn.setAttribute("aria-label", `删除 ${nextSkin.name}`);
      confirmDeleteBtn.setAttribute("aria-label", `确认删除 ${nextSkin.name}`);
      cancelDeleteBtn.setAttribute("aria-label", `取消删除 ${nextSkin.name}`);

      const showActions = isActive && nextSkin.id !== OFFICIAL_SKIN_ID;
      if (!showActions || nextSkin.builtin || skinChanged) {
        confirmingDelete = false;
        deleting = false;
      }
      quickActions.hidden = !showActions;
      deleteBtn.hidden = Boolean(nextSkin.builtin);
      syncDeleteConfirmUi();
    }

    function dispose() {
      thumb.dispose?.();
    }

    return {
      el: card,
      getSkin: () => currentSkin,
      update,
      dispose,
    };
  }

  function matchesCategory(skin, favSet) {
    if (activeFilter === "showcase" && skin.tier !== "showcase") return false;
    if (activeFilter === "simple" && skin.tier !== "simple") return false;
    if (activeFilter === "custom" && skin.tier !== "custom") return false;
    if (activeFilter === "favorites" && !favSet.has(skin.id)) return false;
    return true;
  }

  function matchesSearch(skin, query) {
    if (!query) return true;
    const tokens = query.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return true;
    const hay = buildSkinSearchIndex(skin);
    const wpMode = skin.wallpaper?.mode || "none";
    const effect = skin.ambient?.effect || "none";
    const appearance = skin.appearance || "auto";
    for (const token of tokens) {
      if (token === "无壁纸" || token === "纯色无壁纸") {
        if (wpMode !== "none") return false;
        continue;
      }
      if (token === "无动效" || token === "无特效" || token === "静态") {
        if (effect !== "none") return false;
        continue;
      }
      if (token === "无音效" || token === "静音") {
        if (skin.sound?.enabled) return false;
        continue;
      }
      if (token === "固定明暗") {
        if (appearance !== "light" && appearance !== "dark") return false;
        continue;
      }
      if (!hay.includes(token)) return false;
    }
    return true;
  }

  function matchesFilter(skin, favSet) {
    return matchesCategory(skin, favSet) && matchesSearch(skin, searchQuery);
  }

  function updateEmptyState(visibleCount) {
    emptyState.hidden = visibleCount > 0;
    if (visibleCount > 0) return;
    if (searchQuery) {
      emptyText.textContent = activeFilter === "all"
        ? `没有找到与「${rawSearchQuery}」匹配的皮肤`
        : `当前分类下没有与「${rawSearchQuery}」匹配的皮肤`;
      emptyClearSearchBtn.hidden = activeFilter === "all";
      emptyResetBtn.textContent = activeFilter === "all" ? "清空搜索" : "查看全部皮肤";
    } else if (activeFilter === "favorites") {
      emptyText.textContent = "还没有收藏的皮肤，点卡片右上角 ☆ 即可收藏";
      emptyClearSearchBtn.hidden = true;
      emptyResetBtn.textContent = "查看全部皮肤";
    } else if (activeFilter === "custom") {
      emptyText.textContent = "还没有自建皮肤，点「+ 制作」或拖入图片即可创建";
      emptyClearSearchBtn.hidden = true;
      emptyResetBtn.textContent = "查看全部皮肤";
    } else {
      emptyText.textContent = "当前分类下还没有皮肤";
      emptyClearSearchBtn.hidden = true;
      emptyResetBtn.textContent = "查看全部皮肤";
    }
  }

  function applyVisibilityFilter(snap) {
    const favSet = new Set(snap.preferences?.favoriteSkinIds || []);
    let visibleCount = 0;
    for (const handle of cardMap.values()) {
      const visible = matchesFilter(handle.getSkin(), favSet);
      handle.el.hidden = !visible;
      if (visible) visibleCount += 1;
    }
    updateEmptyState(visibleCount);
  }

  function sync(snap) {
    onboardingBanner.hidden = Boolean(snap.preferences?.dismissedOnboarding);
    const snowOn = snap.preferences?.composerEffect === "snow";
    snowBtn.classList.toggle("is-active", snowOn);
    snowBtn.setAttribute("aria-pressed", snowOn ? "true" : "false");
    snowBtn.textContent = snowOn ? "❄ 落雪已开" : "❄ 输入框落雪";
    const allSkins = runtime.getAllSkins();
    const prevSkin = getPreviousSkin(snap, allSkins);
    prevBtn.disabled = !prevSkin;
    prevBtn.title = prevSkin ? `切回上一套：${prevSkin.name}` : "暂无可切回的上一套皮肤";
    prevBtn.setAttribute("aria-label", prevSkin ? `切回上一套：${prevSkin.name}` : "暂无可切回的上一套皮肤");
    const activeId = snap.effectiveSkin?.id || OFFICIAL_SKIN_ID;
    const favSet = new Set(snap.preferences?.favoriteSkinIds || []);
    const scheme = snap.scheme === "dark" ? "dark" : "light";

    // Reconcile persistent card map in O(N) without replaceChildren when skin list IDs unchanged
    const nextIdSet = new Set(allSkins.map((s) => s.id));
    for (const [id, handle] of cardMap.entries()) {
      if (!nextIdSet.has(id)) {
        handle.dispose?.();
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
    if (compareHandle) compareHandle.sync(snap, allSkins);
  }

  function revealActive() {
    const snap = runtime.getSnapshot();
    sync(snap);
    const activeId = snap.effectiveSkin?.id || snap.activeSkinId || OFFICIAL_SKIN_ID;
    const handle = cardMap.get(activeId);
    if (!handle) return false;
    const favSet = new Set(snap.preferences?.favoriteSkinIds || []);
    const skin = handle.getSkin();
    let changed = false;
    if (!matchesCategory(skin, favSet)) {
      activeFilter = "all";
      syncFilterTabs();
      changed = true;
    }
    if (!matchesSearch(skin, searchQuery)) {
      rawSearchQuery = "";
      searchQuery = "";
      searchInput.value = "";
      changed = true;
    }
    if (changed) applyVisibilityFilter(snap);
    if (handle.el.hidden) return false;
    try {
      handle.el.scrollIntoView?.({ block: "nearest", behavior: "auto" });
    } catch {
      try { handle.el.scrollIntoView?.(); } catch {}
    }
    if (revealTimer) clearTimeout(revealTimer);
    handle.el.classList.remove("is-revealed");
    void handle.el.offsetWidth;
    handle.el.classList.add("is-revealed");
    revealTimer = setTimeout(() => {
      revealTimer = null;
      handle.el.classList.remove("is-revealed");
    }, 1400);
    return true;
  }

  function dispose() {
    clearTimeout(revealTimer);
    closeCompare({ restoreFocus: false });
    for (const handle of cardMap.values()) handle.dispose();
    cardMap.clear();
  }

  return { el: root, sync, revealActive, dispose };
}

import { contrastRatio } from "../../model/contrast.js";
import { sanitizeCustomCss } from "../../model/css-sanitizer.js";
import { readabilityIssues } from "../../model/readability.js";
import {
  MOOD_PALETTE_PRESETS,
  OFFICIAL_SKIN_ID,
  cloneSkin,
  derivePaletteFromSeeds,
  normalizeSkin,
  sanitizeSkinId,
} from "../../model/skin-schema.js";
import { extractPaletteFromImageFile } from "../../services/image-palette.js";
import { el } from "../../utils/dom.js";
import { makeCheckRow, makeFieldRow, makeRange, makeSelect } from "../controls.js";
import { createEditHistory } from "../edit-history.js";

const COLOR_FIELDS = Object.freeze([
  { key: "bg", label: "主背景" },
  { key: "sidebarBg", label: "左侧栏" },
  { key: "surface", label: "卡片底" },
  { key: "composerBg", label: "输入框" },
  { key: "userBubbleBg", label: "用户气泡" },
  { key: "text", label: "正文文字" },
  { key: "accent", label: "主题强调" },
  { key: "line", label: "分割线" },
]);

const TEXT_FONT_OPTIONS = Object.freeze([
  ["default", "系统默认"],
  ["humanist", "现代无衬线"],
  ["serif", "书卷衬线体"],
  ["mono", "极客等宽体"],
]);

const CODE_FONT_OPTIONS = Object.freeze([
  ["default", "系统默认"],
  ["jetbrains", "JetBrains Mono"],
  ["fira", "Fira Code"],
  ["mono", "极客等宽体"],
]);

const CSS_SNIPPETS = Object.freeze([
  { label: "顶部栏", code: 'html[data-ekdp-skin-active="1"] [data-ekds-region="chat-header"] {\n  border-bottom: 1px solid var(--color-line);\n}' },
  { label: "左侧栏", code: 'html[data-ekdp-skin-active="1"] [data-ekds-region="sidebar"] {\n  border-right: 1px solid var(--color-line);\n}' },
  { label: "用户气泡", code: 'html[data-ekdp-skin-active="1"] :is(.u-bub, .q-bub) {\n  border-radius: 16px 16px 4px 16px;\n}' },
  { label: "输入框", code: 'html[data-ekdp-skin-active="1"] .composer-card {\n  box-shadow: 0 8px 24px -10px rgba(0, 0, 0, 0.2);\n}' },
  { label: "代码块", code: 'html[data-ekdp-skin-active="1"] :is(pre, .code-block) {\n  border: 1px solid var(--color-line);\n}' },
]);

function fastCloneSkin(s) {
  if (!s || typeof s !== "object") return s;
  return {
    ...s,
    tags: Array.isArray(s.tags) ? [...s.tags] : [],
    palette: {
      light: { ...(s.palette?.light || {}) },
      dark: { ...(s.palette?.dark || {}) },
    },
    typography: { ...(s.typography || {}) },
    geometry: { ...(s.geometry || {}) },
    material: { ...(s.material || {}) },
    wallpaper: { ...(s.wallpaper || {}) },
    sticker: { ...(s.sticker || {}) },
    ambient: { ...(s.ambient || {}) },
    sound: { ...(s.sound || {}) },
  };
}

function skinFingerprint(skin) {
  const str = JSON.stringify(fastCloneSkin(normalizeSkin(skin)));
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < str.length; i += 1) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(36)}-${(h2 >>> 0).toString(36)}-${str.length}`;
}

function resolveEditSchemeForSkin(skin, snap) {
  if (skin?.appearance === "light" || skin?.appearance === "dark") return skin.appearance;
  const host = snap?.scheme || snap?.effectiveScheme;
  return host === "dark" ? "dark" : "light";
}

function ensureUniqueSkinId(preferredBase, existingIds) {
  preferredBase = sanitizeSkinId(preferredBase, "custom").slice(0, 32);
  const stamp = Date.now().toString(36);
  let candidate = sanitizeSkinId(`${preferredBase}-${stamp}`, `custom-${Date.now().toString(36)}`);
  let n = 1;
  while (existingIds.has(candidate) || candidate === OFFICIAL_SKIN_ID) {
    candidate = sanitizeSkinId(`${preferredBase}-${stamp}-${n}`, `custom-${Date.now().toString(36)}-${n}`);
    n += 1;
  }
  return candidate;
}

function makeFontSelect(doc, baseOptions, onChange) {
  const select = makeSelect(doc, baseOptions, onChange);
  let customOpt = null;
  return {
    el: select,
    set(value, customName = "") {
      const needCustom = value === "custom" || Boolean(customName);
      if (needCustom) {
        const label = customName ? `自定义（${customName}）` : "自定义字体";
        if (!customOpt) {
          customOpt = el(doc, "option", { value: "custom", text: label });
          select.append(customOpt);
        } else {
          customOpt.textContent = label;
        }
      } else if (customOpt) {
        if (typeof customOpt.remove === "function") customOpt.remove();
        else customOpt.parentNode?.removeChild?.(customOpt);
        customOpt = null;
      }
      select.value = value || "default";
    },
  };
}

export function createStudioView({ doc, runtime, onBack, onToast }) {
  let draft = null;
  let editScheme = "light";
  let sourceWasBuiltin = false;
  let baseSkinId = "";
  let baseUpdatedAt = "";
  let baseFingerprint = "";
  let dirty = false;
  let draftRevision = 0;
  let saving = false;
  let sessionToken = 0;
  let uploadSeq = 0;
  let draftSessionId = "";
  let lastSavedSessionId = "";

  const history = createEditHistory({ limit: 50, mergeWindowMs: 800, clone: fastCloneSkin });

  function readDraftSafe() {
    try {
      return typeof runtime?.readDraft === "function" ? runtime.readDraft() : null;
    } catch {
      return null;
    }
  }

  function writeDraftSafe(value) {
    try {
      if (typeof runtime?.writeDraft === "function") runtime.writeDraft(value);
    } catch {}
  }

  function toPreviewSkin(skin) {
    if (!skin) return null;
    return { ...skin, appearance: editScheme };
  }

  function pushPreviewStructural() {
    if (!draft) return;
    runtime.setPreviewSkin(toPreviewSkin(draft));
  }

  function persistDraft() {
    if (!draft) return;
    lastSavedSessionId = draftSessionId;
    writeDraftSafe({
      version: 1,
      sessionId: draftSessionId,
      skin: draft,
      readHistory: history.snapshots,
      editScheme,
      sourceWasBuiltin,
      baseSkinId,
      baseUpdatedAt,
      baseFingerprint,
      updatedAt: Date.now(),
    });
  }

  function hasTargetSkinChanged() {
    if (!draft || sourceWasBuiltin) return false;
    const targetId = baseSkinId || draft.id;
    if (!targetId) return false;
    const customSkins = runtime.getSnapshot()?.customSkins || [];
    const existing = customSkins.find((s) => s?.id === targetId);
    if (!existing) return false;
    if (!baseFingerprint) return true;
    const existingUpdatedAt = typeof existing.updatedAt === "string" ? existing.updatedAt : "";
    if (existingUpdatedAt !== baseUpdatedAt) return true;
    return skinFingerprint(existing) !== baseFingerprint;
  }

  const backBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-ghost",
    text: "← 返回画廊",
    onClick: () => exitToGallery(),
  });
  const nameInput = el(doc, "input", {
    type: "text",
    class: "ekds-input ekds-studio-name",
    "aria-label": "皮肤名称",
    placeholder: "给这套皮肤起个名字",
    onInput: () => {
      if (!draft) return;
      draft.name = nameInput.value;
      recordDraftMutation("name");
    },
    onChange: () => history.seal(),
    onBlur: () => history.seal(),
  });
  const undoBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-ghost ekds-btn-sm",
    text: "撤销",
    title: "撤销上一步修改",
    disabled: true,
    onClick: () => handleUndo(),
  });
  const redoBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-ghost ekds-btn-sm",
    text: "重做",
    title: "重做已撤销修改",
    disabled: true,
    onClick: () => handleRedo(),
  });
  const head = el(doc, "div", { class: "ekds-studio-head" },
    el(doc, "div", { class: "ekds-subhead" }, backBtn, undoBtn, redoBtn),
    nameInput,
  );

  // ===== Step 1: 配色与基调 =====
  const appearanceSel = makeSelect(doc, [
    ["auto", "跟随系统（浅色 + 深色）"],
    ["light", "始终浅色"],
    ["dark", "始终深色"],
  ], (v) => {
    if (!draft) return;
    if (v === "light" || v === "dark") editScheme = v;
    updateDraftStructural((d) => { d.appearance = v; });
    syncControls();
  });

  function switchEditScheme(next) {
    if (next !== "light" && next !== "dark") return;
    if (editScheme === next) return;
    editScheme = next;
    history.seal();
    syncControls();
    if (draft) {
      pushPreviewStructural();
      if (dirty) persistDraft();
    }
  }

  const schemeLightBtn = el(doc, "button", {
    type: "button",
    class: "ekds-chip is-active",
    text: "浅色配色",
    onClick: () => switchEditScheme("light"),
  });
  const schemeDarkBtn = el(doc, "button", {
    type: "button",
    class: "ekds-chip",
    text: "深色配色",
    onClick: () => switchEditScheme("dark"),
  });

  const moodRow = el(doc, "div", { class: "ekds-mood-row" });
  for (const mood of MOOD_PALETTE_PRESETS) {
    moodRow.append(el(doc, "button", {
      type: "button",
      class: "ekds-mood-chip",
      onClick: () => {
        updateDraftStructural((d) => {
          d.palette.light = derivePaletteFromSeeds(mood.light, "light");
          d.palette.dark = derivePaletteFromSeeds(mood.dark, "dark");
        });
        syncControls();
        onToast(`已套用「${mood.name}」双色基调`);
      },
    },
      el(doc, "span", { class: "ekds-mood-dot", style: { background: mood.light.accent } }),
      el(doc, "span", { text: mood.name }),
    ));
  }

  const colorInputs = new Map();
  const colorGrid = el(doc, "div", { class: "ekds-color-grid" });
  for (const field of COLOR_FIELDS) {
    const picker = el(doc, "input", {
      type: "color",
      class: "ekds-swatch-picker",
      "aria-label": field.label,
      onInput: () => {
        if (!draft) return;
        const hex = picker.value;
        updateDraftStructural((d) => {
          const cur = d.palette[editScheme];
          d.palette[editScheme] = derivePaletteFromSeeds({ ...cur, [field.key]: hex }, editScheme);
        }, { mergeKey: `color:${editScheme}:${field.key}` });
        syncColorInputs();
        syncReadability();
      },
      onChange: () => history.seal(),
    });
    const hexOut = el(doc, "code", { class: "ekds-swatch-hex", text: "#000000" });
    colorInputs.set(field.key, { picker, hexOut });
    colorGrid.append(el(doc, "label", { class: "ekds-swatch-item" },
      picker,
      el(doc, "span", { class: "ekds-swatch-meta" }, el(doc, "span", { text: field.label }), hexOut),
    ));
  }

  const autoHarmonizeBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "按背景与主题色一键自动配色",
    onClick: () => {
      if (!draft) return;
      updateDraftStructural((d) => {
        const cur = d.palette[editScheme];
        d.palette[editScheme] = derivePaletteFromSeeds({ bg: cur.bg, text: cur.text, accent: cur.accent }, editScheme);
      });
      syncControls();
      onToast("已自动平衡全套层次与对比度");
    },
  });
  const readabilityBadge = el(doc, "span", { class: "ekds-readability", text: "文字清晰度：清晰舒适" });

  const step1 = el(doc, "details", { class: "ekds-step", open: true },
    el(doc, "summary", { class: "ekds-step__sum", text: "第一步 · 配色与基调" }),
    el(doc, "div", { class: "ekds-step__body" },
      makeFieldRow(doc, "明暗策略", appearanceSel),
      makeFieldRow(doc, "一键情绪配色", moodRow),
      el(doc, "div", { class: "ekds-scheme-switch" }, schemeLightBtn, schemeDarkBtn, readabilityBadge),
      colorGrid,
      autoHarmonizeBtn,
    ),
  );

  // ===== Step 2: 壁纸、通透与字体 =====
  const wpModeSel = makeSelect(doc, [
    ["none", "纯色背景（无壁纸）"],
    ["procedural", "内置艺术渐变"],
    ["blob", "自选本地图片"],
  ], (v) => {
    updateDraftStructural((d) => {
      d.wallpaper.mode = v;
      if (v === "procedural" && d.wallpaper.procedural === "none") d.wallpaper.procedural = "aurora-glass";
    });
    syncWallpaperVisibility();
  });

  const wpPresetSel = makeSelect(doc, [
    ["aurora-glass", "极光弥散流体"],
    ["sakura-dusk", "樱色暮光画卷"],
    ["warm-paper", "暖纸纹理"],
    ["retro-blue", "蓝银怀旧渐变"],
    ["cyber-grid", "赛博网格光影"],
  ], (v) => updateDraftStructural((d) => { d.wallpaper.mode = "procedural"; d.wallpaper.procedural = v; }));

  const wpFileInput = el(doc, "input", {
    type: "file",
    accept: "image/png,image/jpeg,image/webp,image/gif",
    hidden: true,
    onChange: async () => {
      const file = wpFileInput.files?.[0];
      wpFileInput.value = "";
      if (!file || !draft) return;
      await replaceWallpaper(file);
    },
  });
  const wpUploadBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-sm",
    text: "选择图片并自动取色",
    onClick: () => wpFileInput.click(),
  });
  const wpPresetRow = makeFieldRow(doc, "艺术背景", wpPresetSel);
  const wpUploadRow = makeFieldRow(doc, "本地图片", wpUploadBtn, wpFileInput);

  // Hot-path sliders: call runtime.setPreviewHotVars (0ms rAF CSS var update, 0 stylesheet recompile!)
  const dimSlider = makeRange(doc, { label: "壁纸护眼压暗", min: 0, max: 80, onInput: (v) => updateDraftHot((d) => { d.wallpaper.dimOpacity = v; }, "hot:wallpaper.dimOpacity") });
  const wpOpacitySlider = makeRange(doc, { label: "壁纸可见度", min: 15, max: 100, onInput: (v) => updateDraftHot((d) => { d.wallpaper.opacity = v; }, "hot:wallpaper.opacity") });
  const wpBlurSlider = makeRange(doc, { label: "背景柔焦", min: 0, max: 20, unit: "px", onInput: (v) => updateDraftHot((d) => { d.wallpaper.blurPx = v; }, "hot:wallpaper.blurPx") });
  const sideOpacitySlider = makeRange(doc, { label: "侧栏不透明度", min: 45, max: 100, onInput: (v) => updateDraftHot((d) => { d.material.sidebarOpacity = v; }, "hot:material.sidebarOpacity") });
  const compOpacitySlider = makeRange(doc, { label: "输入框不透明度", min: 55, max: 100, onInput: (v) => updateDraftHot((d) => { d.material.composerOpacity = v; }, "hot:material.composerOpacity") });
  const readingPlateToggle = el(doc, "input", {
    type: "checkbox",
    onChange: () => updateDraftStructural((d) => { d.material.readingPlate = readingPlateToggle.checked; }),
  });
  const readingAlphaSlider = makeRange(doc, { label: "护眼底板浓度", min: 65, max: 98, onInput: (v) => updateDraftHot((d) => { d.material.readingPlateOpacity = v; }, "hot:material.readingPlateOpacity") });

  const uiFontSel = makeFontSelect(doc, TEXT_FONT_OPTIONS, (v) => updateDraftStructural((d) => { d.typography.uiFont = v; }));
  const transcriptFontSel = makeFontSelect(doc, TEXT_FONT_OPTIONS, (v) => updateDraftStructural((d) => { d.typography.transcriptFont = v; }));
  const codeFontSel = makeFontSelect(doc, CODE_FONT_OPTIONS, (v) => updateDraftStructural((d) => { d.typography.codeFont = v; }));

  const radiusSel = makeSelect(doc, [
    ["default", "默认圆角"],
    ["soft", "柔和圆润"],
    ["superellipse", "超椭圆大圆角"],
    ["sharp", "利落折角"],
  ], (v) => updateDraftStructural((d) => { d.geometry.radiusScale = v; }));

  const ambientSel = makeSelect(doc, [
    ["none", "关闭动效"],
    ["stardust", "星尘微光"],
    ["sakura", "柔雾飘樱"],
    ["snow", "轻盈微雪"],
    ["scanlines", "复古扫描线"],
    ["aurora-glow", "边缘呼吸光晕"],
  ], (v) => updateDraftStructural((d) => { d.ambient.effect = v; }));

  const soundSel = makeSelect(doc, [
    ["none", "关闭提示音"],
    ["soft-chime", "柔和风铃"],
    ["retro-qq", "经典复古 2009"],
  ], (v) => updateDraftStructural((d) => {
    d.sound.preset = v;
    d.sound.enabled = v !== "none";
  }));

  const soundAuditionRow = el(doc, "div", { class: "ekds-inline-btns" },
    el(doc, "button", { type: "button", class: "ekds-mini-btn", text: "试听开始", onClick: () => draft && runtime.testSound(draft, "start") }),
    el(doc, "button", { type: "button", class: "ekds-mini-btn", text: "试听完成", onClick: () => draft && runtime.testSound(draft, "complete") }),
    el(doc, "button", { type: "button", class: "ekds-mini-btn", text: "试听提醒", onClick: () => draft && runtime.testSound(draft, "approval") }),
  );

  const wpSlidersWrap = el(doc, "div", {
    class: "ekds-stack",
    onChange: () => history.seal(),
    onPointerup: () => history.seal(),
  },
    dimSlider.el,
    wpOpacitySlider.el,
    wpBlurSlider.el,
    sideOpacitySlider.el,
    compOpacitySlider.el,
    makeCheckRow(doc, readingPlateToggle, "开启对话阅读护眼底板（有壁纸时推荐）"),
    readingAlphaSlider.el,
  );

  const step2 = el(doc, "details", { class: "ekds-step" },
    el(doc, "summary", { class: "ekds-step__sum", text: "第二步 · 壁纸、通透与字体" }),
    el(doc, "div", { class: "ekds-step__body" },
      makeFieldRow(doc, "背景模式", wpModeSel),
      wpPresetRow,
      wpUploadRow,
      wpSlidersWrap,
      makeFieldRow(doc, "界面字体", uiFontSel.el),
      makeFieldRow(doc, "阅读字体", transcriptFontSel.el),
      makeFieldRow(doc, "代码字体", codeFontSel.el),
      makeFieldRow(doc, "圆角风格", radiusSel),
      makeFieldRow(doc, "氛围动效", ambientSel),
      makeFieldRow(doc, "操作提示音", soundSel),
      soundAuditionRow,
    ),
  );

  // ===== Step 3: 高级样式 CSS (collapsed by default) =====
  const cssWarnEl = el(doc, "div", { class: "ekds-warn-box", hidden: true });
  const cssArea = el(doc, "textarea", {
    class: "ekds-textarea",
    rows: 6,
    placeholder: "进阶玩家可在此输入自定义 CSS（自动拦截外链与脚本，不会锁死恢复按钮）",
    onInput: () => {
      if (!draft) return;
      updateDraftStructural((d) => { d.customCss = cssArea.value; }, { mergeKey: "customCss" });
      syncCssSafety();
    },
    onChange: () => history.seal(),
    onBlur: () => history.seal(),
  });
  const snippetRow = el(doc, "div", { class: "ekds-inline-btns" });
  for (const snip of CSS_SNIPPETS) {
    snippetRow.append(el(doc, "button", {
      type: "button",
      class: "ekds-mini-btn",
      text: `+ ${snip.label}`,
      onClick: () => {
        if (!draft) return;
        const prefix = cssArea.value.trim() ? `${cssArea.value.trim()}\n\n` : "";
        cssArea.value = `${prefix}${snip.code}`;
        updateDraftStructural((d) => { d.customCss = cssArea.value; });
        syncCssSafety();
      },
    }));
  }

  const step3 = el(doc, "details", { class: "ekds-step" },
    el(doc, "summary", { class: "ekds-step__sum", text: "第三步 · 高级样式 CSS（进阶玩家）" }),
    el(doc, "div", { class: "ekds-step__body" },
      el(doc, "small", { class: "ekds-muted", text: "快捷插入常用区域规则：" }),
      snippetRow,
      cssArea,
      cssWarnEl,
      el(doc, "small", { class: "ekds-muted", text: "安全护栏已启用：禁止外部网址与脚本，并自动保护顶部「恢复官方」按钮。" }),
    ),
  );

  // ===== Sticky bottom action bar =====
  const discardBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    text: "放弃改动",
    onClick: () => discardAndExit(),
  });
  const saveAsBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn",
    text: "另存新皮肤",
    onClick: () => void commitSave({ asNew: true }),
  });
  const saveBtn = el(doc, "button", {
    type: "button",
    class: "ekds-btn ekds-btn-primary",
    text: "保存生效",
    onClick: () => void commitSave({ asNew: false }),
  });
  const stickyBar = el(doc, "div", { class: "ekds-sticky-bar" }, discardBtn, saveAsBtn, saveBtn);

  const body = el(doc, "div", { class: "ekds-studio-body" }, step1, step2, step3);
  const root = el(doc, "div", {
    class: "ekds-view ekds-studio-view",
    "data-ekdp-view": "studio",
    hidden: true,
    onKeydown: (e) => {
      if (!draft || (!e.metaKey && !e.ctrlKey) || e.altKey) return;
      const target = e.target;
      const tag = String(target?.tagName || "").toUpperCase();
      if (tag === "TEXTAREA" || (tag === "INPUT" && target?.type === "text")) return;
      const key = String(e.key || "").toLowerCase();
      if (key === "z" && !e.shiftKey) {
        if (!history.canUndo()) return;
        e.preventDefault?.();
        handleUndo();
      } else if ((key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey)) {
        if (!history.canRedo()) return;
        e.preventDefault?.();
        handleRedo();
      }
    },
  },
    head,
    body,
    stickyBar,
  );

  function syncHistoryButtons() {
    undoBtn.disabled = !history.canUndo();
    redoBtn.disabled = !history.canRedo();
  }

  function recordDraftMutation(mergeKey = null) {
    dirty = true;
    draftRevision += 1;
    history.push(draft, { mergeKey });
    syncHistoryButtons();
    persistDraft();
  }

  function updateDraftHot(mutator, mergeKey = null) {
    if (!draft) return;
    mutator(draft);
    runtime.setPreviewHotVars(toPreviewSkin(draft));
    recordDraftMutation(mergeKey);
  }

  function updateDraftStructural(mutator, { mergeKey = null } = {}) {
    if (!draft) return;
    mutator(draft);
    draft = cloneSkin(normalizeSkin(draft));
    pushPreviewStructural();
    recordDraftMutation(mergeKey);
  }

  function applyRestoredSkin(skin) {
    if (!skin) return;
    draft = cloneSkin(normalizeSkin(skin));
    if (!sourceWasBuiltin && baseSkinId) draft.id = baseSkinId;
    draftRevision += 1;
    dirty = true;
    syncControls();
    pushPreviewStructural();
    persistDraft();
  }

  function handleUndo() {
    if (!draft) return;
    applyRestoredSkin(history.undo());
  }

  function handleRedo() {
    if (!draft) return;
    applyRestoredSkin(history.redo());
  }

  function syncColorInputs() {
    if (!draft) return;
    const p = draft.palette[editScheme];
    for (const [key, pair] of colorInputs) {
      const hex = p[key] || "#808080";
      if (pair.picker.value !== hex) pair.picker.value = hex;
      if (pair.hexOut.textContent !== hex) pair.hexOut.textContent = hex;
    }
  }

  function syncReadability() {
    if (!draft) return;
    const p = draft.palette[editScheme];
    const rawIssues = readabilityIssues(p);
    const issues = Array.isArray(rawIssues) ? rawIssues.filter(Boolean) : [];
    if (issues.length > 0) {
      readabilityBadge.textContent = `已自动调整${issues.join("、")}的对比度`;
      readabilityBadge.classList.toggle("is-warn", false);
      return;
    }
    const ok = contrastRatio(p.text, p.bg) >= 4.5;
    readabilityBadge.textContent = ok ? "文字清晰度：清晰舒适" : "文字清晰度：偏弱，建议微调";
    readabilityBadge.classList.toggle("is-warn", !ok);
  }

  function syncWallpaperVisibility() {
    if (!draft) return;
    const mode = draft.wallpaper.mode;
    wpPresetRow.hidden = mode !== "procedural";
    wpUploadRow.hidden = mode !== "blob";
    wpSlidersWrap.hidden = mode === "none";
  }

  function syncCssSafety() {
    if (!draft) return;
    const check = sanitizeCustomCss(draft.customCss || "", { assetUrls: runtime.getSnapshot().assetUrls });
    if (check.warnings.length > 0) {
      cssWarnEl.textContent = check.warnings.join("；");
      cssWarnEl.hidden = false;
    } else {
      cssWarnEl.hidden = true;
    }
  }

  function syncControls() {
    if (!draft) return;
    nameInput.value = draft.name || "";
    appearanceSel.value = draft.appearance || "auto";
    schemeLightBtn.classList.toggle("is-active", editScheme === "light");
    schemeDarkBtn.classList.toggle("is-active", editScheme === "dark");

    syncColorInputs();
    syncReadability();

    wpModeSel.value = draft.wallpaper.mode;
    wpPresetSel.value = draft.wallpaper.procedural === "none" ? "aurora-glass" : draft.wallpaper.procedural;
    dimSlider.set(draft.wallpaper.dimOpacity);
    wpOpacitySlider.set(draft.wallpaper.opacity);
    wpBlurSlider.set(draft.wallpaper.blurPx);
    sideOpacitySlider.set(draft.material.sidebarOpacity);
    compOpacitySlider.set(draft.material.composerOpacity);
    readingPlateToggle.checked = Boolean(draft.material.readingPlate);
    readingAlphaSlider.set(draft.material.readingPlateOpacity);
    uiFontSel.set(draft.typography.uiFont, draft.typography.customUiFont);
    transcriptFontSel.set(draft.typography.transcriptFont, draft.typography.customTranscriptFont);
    codeFontSel.set(draft.typography.codeFont, draft.typography.customCodeFont);
    radiusSel.value = draft.geometry.radiusScale;
    ambientSel.value = draft.ambient.effect;
    soundSel.value = draft.sound.enabled ? draft.sound.preset : "none";
    cssArea.value = draft.customCss || "";
    syncWallpaperVisibility();
    syncCssSafety();
    syncHistoryButtons();
  }

  async function replaceWallpaper(file) {
    if (!file || !draft) return false;
    const mySession = sessionToken;
    const myUpload = ++uploadSeq;
    const isStale = () => !draft || sessionToken !== mySession || uploadSeq !== myUpload;
    try {
      const extracted = await extractPaletteFromImageFile(file);
      if (isStale()) return false;
      let blobId = "";
      let assetName = file.name;
      if (runtime.hasBlobApi()) {
        const up = await runtime.uploadAsset(file, "image", "skins/wallpapers");
        if (isStale()) return false;
        blobId = up.meta.id;
        assetName = up.assetName;
      }
      if (isStale()) return false;
      updateDraftStructural((d) => {
        d.palette.light = derivePaletteFromSeeds({ ...d.palette.light, accent: extracted.accentHex }, "light");
        d.palette.dark = derivePaletteFromSeeds({ ...d.palette.dark, accent: extracted.accentHex }, "dark");
        if (blobId) {
          d.wallpaper.mode = "blob";
          d.wallpaper.blobId = blobId;
          d.wallpaper.assetName = assetName;
          d.material.readingPlate = true;
          d.material.sidebarOpacity = 82;
          d.material.composerOpacity = 88;
        }
      });
      syncControls();
      onToast(blobId ? "壁纸已载入并自动提取配色" : "已自动提取配色（当前环境不支持保存大图）");
      return true;
    } catch (err) {
      if (isStale()) return false;
      onToast(err?.message || "图片处理失败", true);
      return false;
    }
  }

  function openForSkin(skin, { mode = "edit" } = {}) {
    sessionToken += 1;
    uploadSeq += 1;
    saving = false;
    dirty = false;
    draftSessionId = `draft-${Date.now().toString(36)}-${sessionToken}`;
    const snap = runtime.getSnapshot();
    if (mode === "create" || !skin || skin.id === OFFICIAL_SKIN_ID) {
      sourceWasBuiltin = true;
      baseSkinId = "";
      baseUpdatedAt = "";
      baseFingerprint = "";
      draft = cloneSkin(normalizeSkin({
        id: `custom-${Date.now().toString(36)}`,
        name: "我的新皮肤",
        subtitle: "在皮肤工作室中定制的专属主题",
        author: "我",
        tier: "custom",
        builtin: false,
        appearance: "auto",
      }));
    } else {
      sourceWasBuiltin = Boolean(skin.builtin);
      const normalizedSource = normalizeSkin(skin);
      draft = cloneSkin(normalizedSource);
      if (sourceWasBuiltin) {
        baseSkinId = "";
        baseUpdatedAt = "";
        baseFingerprint = "";
        draft.id = sanitizeSkinId(`${skin.id}-custom-${Date.now().toString(36).slice(-4)}`);
        draft.name = `${skin.name} · 定制版`;
        draft.builtin = false;
        draft.tier = "custom";
      } else {
        baseSkinId = normalizedSource.id;
        baseUpdatedAt = normalizedSource.updatedAt || "";
        baseFingerprint = skinFingerprint(normalizedSource);
      }
    }
    editScheme = resolveEditSchemeForSkin(draft, snap);
    history.reset(draft);
    syncControls();
    pushPreviewStructural();
  }

  function resumeDraft() {
    const saved = readDraftSafe();
    if (!saved || typeof saved !== "object" || !saved.skin) return false;
    sessionToken += 1;
    uploadSeq += 1;
    saving = false;
    dirty = true;
    const snap = runtime.getSnapshot();
    draft = cloneSkin(normalizeSkin(saved.skin));
    sourceWasBuiltin = Boolean(saved.sourceWasBuiltin);
    baseSkinId = typeof saved.baseSkinId === "string" ? saved.baseSkinId : "";
    baseUpdatedAt = typeof saved.baseUpdatedAt === "string" ? saved.baseUpdatedAt : "";
    baseFingerprint = typeof saved.baseFingerprint === "string" ? saved.baseFingerprint : "";
    editScheme = (saved.editScheme === "light" || saved.editScheme === "dark")
      ? saved.editScheme
      : resolveEditSchemeForSkin(draft, snap);
    const curHist = history.current();
    const sameSession = Boolean(
      saved.sessionId
      && saved.sessionId === lastSavedSessionId
      && curHist
      && skinFingerprint(curHist) === skinFingerprint(draft),
    );
    draftSessionId = saved.sessionId || `draft-${Date.now().toString(36)}-${sessionToken}`;
    if (!sameSession) {
      history.reset(draft);
    }
    syncControls();
    pushPreviewStructural();
    if (!sourceWasBuiltin && hasTargetSkinChanged()) {
      onToast("原皮肤已变更，保存时将另存为新皮肤以避免覆盖");
    }
    return true;
  }

  async function commitSave({ asNew = false } = {}) {
    if (!draft || saving) return;
    saving = true;
    const mySession = sessionToken;
    const savedRevision = draftRevision;
    try {
      const toSave = cloneSkin(draft);
      toSave.name = String(nameInput.value || "").trim() || "我的自定义皮肤";
      const targetChanged = !asNew && !sourceWasBuiltin && hasTargetSkinChanged();
      const existingIds = new Set([
        ...(runtime.getSnapshot()?.customSkins || []),
        ...(typeof runtime.getAllSkins === "function" ? runtime.getAllSkins() : []),
      ].map((s) => s?.id).filter(Boolean));
      if (asNew || sourceWasBuiltin || targetChanged || toSave.id === OFFICIAL_SKIN_ID) {
        toSave.id = ensureUniqueSkinId(toSave.name, existingIds);
        toSave.builtin = false;
        toSave.tier = "custom";
      }
      const saved = await runtime.saveCustomSkin(toSave, {
        activate: true,
        createOnly: asNew || sourceWasBuiltin || targetChanged,
      });
      if (sessionToken !== mySession) return;
      if (draftRevision !== savedRevision) {
        baseSkinId = saved.id;
        baseUpdatedAt = saved.updatedAt;
        baseFingerprint = skinFingerprint(saved);
        sourceWasBuiltin = false;
        draft.id = saved.id;
        persistDraft();
        pushPreviewStructural();
        onToast("已保存先前版本，最新改动仍留在草稿中");
        return;
      }
      sessionToken += 1;
      uploadSeq += 1;
      draft = null;
      dirty = false;
      lastSavedSessionId = "";
      history.clear();
      writeDraftSafe(null);
      onToast(targetChanged
        ? `已另存并启用「${toSave.name}」（原皮肤已变更，未覆盖）`
        : `已保存并启用「${toSave.name}」`);
      onBack({ saved: true });
    } catch (err) {
      onToast(err?.message || "保存皮肤失败", true);
    } finally {
      if (sessionToken === mySession) saving = false;
    }
  }

  function exitToGallery() {
    sessionToken += 1;
    uploadSeq += 1;
    if (dirty && draft) persistDraft();
    draft = null;
    runtime.setPreviewSkin(null);
    onBack();
  }

  function discardAndExit() {
    sessionToken += 1;
    uploadSeq += 1;
    dirty = false;
    draft = null;
    lastSavedSessionId = "";
    history.clear();
    writeDraftSafe(null);
    runtime.setPreviewSkin(null);
    onBack();
  }

  return {
    el: root,
    openForSkin,
    resumeDraft,
    replaceWallpaper,
    suspend() { sessionToken += 1; uploadSeq += 1; },
    sync() {},
  };
}

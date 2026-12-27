import { sanitizeHex } from "../../model/contrast.js";
import { el } from "../../utils/dom.js";
import { makeCheckRow, makeFieldRow, makeRange, makeSelect } from "../controls.js";

const READING_FONT_VALUES = new Set(["skin", "default", "serif", "humanist", "mono"]);

export function createLayoutView({ doc, runtime, onBack }) {
  const head = el(doc, "div", { class: "ekds-subhead" },
    el(doc, "button", { type: "button", class: "ekds-btn ekds-btn-ghost", text: "← 返回画廊", onClick: onBack }),
    el(doc, "strong", { class: "ekds-subhead__title", text: "阅读与排版" }),
  );

  const wideCheck = el(doc, "input", { type: "checkbox", onChange: () => void runtime.updateTweaksConfig({ widescreen: wideCheck.checked }) });
  const widthRange = makeRange(doc, { label: "宽屏最大宽度", min: 840, max: 1800, step: 20, unit: "px", onInput: (v) => void runtime.updateTweaksConfig({ chatMaxWidth: v, widescreen: true }) });
  const tidyCheck = el(doc, "input", { type: "checkbox", onChange: () => void runtime.updateTweaksConfig({ sidebarTidy: tidyCheck.checked }) });
  const densitySel = makeSelect(doc, [["default", "默认间距"], ["airy", "舒展（留白更多）"], ["compact", "紧凑（一屏看更多）"]], (v) => void runtime.updateTweaksConfig({ density: v }));
  const bodyScaleSel = makeSelect(doc, [["90", "较小 · 90%"], ["100", "默认 · 100%"], ["110", "舒适 · 110%"], ["120", "大字 · 120%"]], (v) => void runtime.updateTweaksConfig({ bodyFontScale: Number(v) }));
  let readingFontSeq = 0;
  const readingFontError = el(doc, "p", { class: "ekds-muted", hidden: true });
  readingFontError.setAttribute("role", "alert");
  const readingFontSel = makeSelect(doc, [
    ["skin", "跟随当前皮肤"],
    ["default", "系统默认"],
    ["serif", "衬线体"],
    ["humanist", "人文无衬线"],
    ["mono", "等宽体"],
  ], async (v) => {
    const seq = ++readingFontSeq;
    readingFontError.hidden = true;
    readingFontError.textContent = "";
    try {
      const res = await runtime.updatePreferences({ readingFont: v });
      if (seq !== readingFontSeq || !res || res.ok !== false) return;
      readingFontError.textContent = res.error ? `正文阅读字体未保存：${res.error}` : "正文阅读字体未保存，仅当前会话生效。";
      readingFontError.hidden = false;
    } catch (err) {
      if (seq !== readingFontSeq) return;
      readingFontError.textContent = `正文阅读字体保存失败：${err?.message || err}`;
      readingFontError.hidden = false;
    }
  });
  readingFontSel.setAttribute("data-ekdp-layout-reading-font", "1");
  const codeScaleRange = makeRange(doc, { label: "代码块字号比例", min: 85, max: 120, step: 5, onInput: (v) => void runtime.updateTweaksConfig({ subtleCodeFontScale: v }) });
  const cornerSel = makeSelect(doc, [["default", "默认圆角"], ["soft", "柔和圆角 · 18px"], ["square", "利落直角 · 4px"]], (v) => void runtime.updateTweaksConfig({ cornerStyle: v }));
  const accentPresetSel = makeSelect(doc, [
    ["default", "默认（跟随官方）"],
    ["glacier", "冰川蓝 (#1783ff)"],
    ["emerald", "翡翠绿 (#0f9d76)"],
    ["amber", "琥珀橙 (#d97706)"],
    ["coral", "珊瑚红 (#e11d48)"],
    ["teal", "石墨青 (#0891b2)"],
    ["custom", "自定义颜色"],
  ], (v) => void runtime.updateTweaksConfig({ accentPreset: v }));
  accentPresetSel.setAttribute("data-ekdp-layout-accent-preset", "1");

  const customHexColor = el(doc, "input", {
    type: "color",
    class: "ekds-swatch-picker",
    value: "#1783ff",
    onInput: () => {
      customHexText.value = customHexColor.value;
      void runtime.updateTweaksConfig({ accentPreset: "custom", customAccentHex: customHexColor.value });
    },
  });
  const customHexText = el(doc, "input", {
    type: "text",
    class: "ekds-input",
    placeholder: "#1783ff",
    "data-ekdp-layout-custom-hex": "1",
    style: { width: "110px", height: "28px" },
    onChange: () => {
      const hex = sanitizeHex(customHexText.value);
      if (hex) {
        customHexColor.value = hex;
        void runtime.updateTweaksConfig({ accentPreset: "custom", customAccentHex: hex });
      }
    },
  });
  const customHexRow = makeFieldRow(doc, "自定义强调色", el(doc, "div", { class: "ekds-inline-btns" }, customHexColor, customHexText));
  customHexRow.hidden = true;

  const composerFxSel = makeSelect(doc, [["none", "关闭"], ["snow", "反重力风 · 输入框落雪"]], (v) => void runtime.updatePreferences({ composerEffect: v }));
  const accentModeSel = makeSelect(doc, [["skin", "跟随当前皮肤配色"], ["tweaks", "始终使用个人强调色"]], (v) => void runtime.updatePreferences({ accentOverrideMode: v }));
  const quickModeSel = makeSelect(doc, [["auto", "启用皮肤时自动显示"], ["always", "始终显示"], ["hidden", "隐藏悬浮换肤钮"]], (v) => void runtime.updatePreferences({ quickSwitcherMode: v }));
  const dotCheck = el(doc, "input", { type: "checkbox", onChange: () => void runtime.updatePreferences({ quickSwitcherCollapsed: dotCheck.checked }) });
  const muteCheck = el(doc, "input", { type: "checkbox", onChange: () => void runtime.updatePreferences({ soundMuted: muteCheck.checked }) });

  const root = el(doc, "div", { class: "ekds-view ekds-layout-view", "data-ekdp-view": "layout", hidden: true },
    head,
    el(doc, "section", { class: "ekds-panel-card" },
      el(doc, "strong", { text: "阅读宽度与字号" }),
      makeCheckRow(doc, wideCheck, "开启对话区宽屏模式"),
      widthRange.el,
      makeFieldRow(doc, "对话间距", densitySel),
      makeFieldRow(doc, "正文字号", bodyScaleSel),
      makeFieldRow(doc, "正文阅读字体", readingFontSel),
      el(doc, "p", { class: "ekds-muted", text: "仅作用于非官方皮肤正文，不影响 UI 与代码字体。" }),
      readingFontError,
      codeScaleRange.el,
      makeFieldRow(doc, "输入框与代码块圆角", cornerSel),
      makeCheckRow(doc, tidyCheck, "精简左侧栏顶部（自动避让其他控件）"),
    ),
    el(doc, "section", { class: "ekds-panel-card" },
      el(doc, "strong", { text: "强调色与氛围特效" }),
      makeFieldRow(doc, "输入框氛围特效", composerFxSel),
      makeFieldRow(doc, "个人强调色预设", accentPresetSel),
      customHexRow,
      makeFieldRow(doc, "强调色优先级", accentModeSel),
      el(doc, "p", { class: "ekds-muted", text: "上述排版与强调色配置与 Kimi Code 插件设置页实时互通，在这里调整即可直接生效。" }),
    ),
    el(doc, "section", { class: "ekds-panel-card" },
      el(doc, "strong", { text: "悬浮换肤钮与音效" }),
      makeFieldRow(doc, "右上角快捷换肤钮", quickModeSel),
      makeCheckRow(doc, dotCheck, "将快捷换肤钮收成极简小圆点"),
      makeCheckRow(doc, muteCheck, "全局静音（关闭所有皮肤提示音）"),
      el(doc, "p", { class: "ekds-muted", text: "隐藏悬浮换肤钮后，可随时在此处、皮肤中心顶部或插件设置页一键恢复显示。" }),
    ),
  );

  function sync(snap) {
    const c = snap.tweaksConfig, p = snap.preferences;
    if (c) {
      wideCheck.checked = Boolean(c.widescreen);
      widthRange.set(c.chatMaxWidth);
      tidyCheck.checked = Boolean(c.sidebarTidy);
      densitySel.value = c.density;
      bodyScaleSel.value = String(c.bodyFontScale);
      codeScaleRange.set(c.subtleCodeFontScale);
      cornerSel.value = c.cornerStyle;
      accentPresetSel.value = c.accentPreset || "default";
      customHexRow.hidden = c.accentPreset !== "custom";
      const validHex = sanitizeHex(c.customAccentHex);
      if (validHex) customHexColor.value = validHex;
      if (doc.activeElement !== customHexText) customHexText.value = c.customAccentHex || "";
    }
    if (p) {
      readingFontSel.value = READING_FONT_VALUES.has(p.readingFont) ? p.readingFont : "skin";
      composerFxSel.value = p.composerEffect || "none";
      accentModeSel.value = p.accentOverrideMode;
      quickModeSel.value = p.quickSwitcherMode;
      dotCheck.checked = Boolean(p.quickSwitcherCollapsed);
      muteCheck.checked = Boolean(p.soundMuted);
    }
  }

  return { el: root, sync };
}

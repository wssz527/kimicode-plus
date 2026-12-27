import {
  DARK_FOREGROUND,
  LIGHT_FOREGROUND,
  WCAG_AA_NORMAL,
  contrastRatio,
  ensureAccessibleInk,
  isLightColor,
  mixHex,
  pickAccessibleForeground,
  sanitizeHex,
} from "./contrast.js";

const TEXT_MIN_RATIO = WCAG_AA_NORMAL;
const CARET_MIN_RATIO = 3;
const MAIN_INK_FALLBACK_RATIO = 3;

function pickMainInk(fg, bg, minRatio = TEXT_MIN_RATIO) {
  const cleanFg = sanitizeHex(fg);
  const cleanBg = sanitizeHex(bg);
  if (!cleanFg || !cleanBg) return cleanFg || fg;
  const ratio = contrastRatio(cleanFg, cleanBg);
  if (ratio >= minRatio) return cleanFg;
  if (ratio < MAIN_INK_FALLBACK_RATIO) {
    const pick = pickAccessibleForeground(cleanBg, [LIGHT_FOREGROUND, DARK_FOREGROUND], minRatio);
    return pick.passesAA ? pick.color : ensureAccessibleInk(pick.color, cleanBg, minRatio);
  }
  return ensureAccessibleInk(cleanFg, cleanBg, minRatio);
}

function ensureInk(fg, bg, minRatio = TEXT_MIN_RATIO) {
  const cleanFg = sanitizeHex(fg);
  const cleanBg = sanitizeHex(bg);
  if (!cleanFg || !cleanBg) return cleanFg || fg;
  if (contrastRatio(cleanFg, cleanBg) >= minRatio) return cleanFg;
  return ensureAccessibleInk(cleanFg, cleanBg, minRatio);
}

function evaluateReadability(palette = {}, scheme) {
  const src = palette && typeof palette === "object" ? palette : {};
  const bg = sanitizeHex(src.bg);
  const isDark = scheme ? scheme === "dark" : (bg ? !isLightColor(bg) : false);
  const diffAlpha = isDark ? 0.16 : 0.12;

  const sidebarBg = sanitizeHex(src.sidebarBg) || bg;
  const surface = sanitizeHex(src.surface) || bg;
  const composerBg = sanitizeHex(src.composerBg) || bg;
  const userBubbleBg = sanitizeHex(src.userBubbleBg) || bg;
  const codeBg = sanitizeHex(src.codeBg) || bg;

  const issues = new Set();
  const tokens = { diffAlpha };

  const apply = (key, label, value, targetBg, resolve) => {
    const clean = sanitizeHex(value);
    const next = clean && targetBg ? resolve(clean, targetBg) : (clean || value);
    tokens[key] = next;
    if (clean && targetBg && next !== clean && label) issues.add(label);
    return next;
  };

  const text = apply("text", "正文", src.text, bg, (c, b) => pickMainInk(c, b));
  apply("textMuted", "次要文字", src.textMuted, bg, (c, b) => ensureInk(c, b));
  apply("link", "链接", src.link, bg, (c, b) => ensureInk(c, b));
  apply("sidebarText", "侧栏文字", src.text, sidebarBg, (c, b) => pickMainInk(c, b));
  apply("surfaceText", "面板文字", src.text, surface, (c, b) => pickMainInk(c, b));
  apply("surfaceMuted", "面板文字", src.textMuted, surface, (c, b) => ensureInk(c, b));

  const composerText = apply("composerText", "输入框文字", src.text, composerBg, (c, b) => pickMainInk(c, b));
  apply("composerPlaceholder", "占位文字", src.textMuted, composerBg, (c, b) => ensureInk(c, b));
  const rawCaret = apply("composerCaret", "输入框光标", src.accent, composerBg, (c, b) => ensureInk(c, b, CARET_MIN_RATIO));
  if (rawCaret && composerBg && contrastRatio(rawCaret, composerBg) < CARET_MIN_RATIO) {
    tokens.composerCaret = composerText;
  }

  apply("userBubbleText", "气泡文字", src.text, userBubbleBg, (c, b) => pickMainInk(c, b));
  apply("userBubbleMuted", "气泡文字", src.textMuted, userBubbleBg, (c, b) => ensureInk(c, b));
  apply("userBubbleLink", "气泡文字", src.link, userBubbleBg, (c, b) => ensureInk(c, b));

  apply("syntaxComment", "代码注释", src.syntaxComment, codeBg, (c, b) => ensureInk(c, b));
  apply("syntaxString", "代码高亮", src.syntaxString, codeBg, (c, b) => ensureInk(c, b));
  apply("syntaxKeyword", "代码高亮", src.syntaxKeyword, codeBg, (c, b) => ensureInk(c, b));
  apply("syntaxFunction", "代码高亮", src.syntaxFunction, codeBg, (c, b) => ensureInk(c, b));
  apply("syntaxNumber", "代码高亮", src.syntaxNumber, codeBg, (c, b) => ensureInk(c, b));

  const cleanDiffAdd = sanitizeHex(src.diffAdd);
  const diffAddBg = cleanDiffAdd && bg ? mixHex(cleanDiffAdd, bg, diffAlpha) : bg;
  apply("diffAdd", "差异色", src.diffAdd, diffAddBg, (c, b) => ensureInk(c, b));

  const cleanDiffDel = sanitizeHex(src.diffDel);
  const diffDelBg = cleanDiffDel && bg ? mixHex(cleanDiffDel, bg, diffAlpha) : bg;
  apply("diffDel", "差异色", src.diffDel, diffDelBg, (c, b) => ensureInk(c, b));

  tokens.textStrong = isDark ? pickMainInk("#ffffff", bg) : text;
  tokens.sendIcon = pickMainInk(bg, text);

  return { tokens, issues: [...issues] };
}

export function resolveReadableTokens(palette, scheme) {
  return evaluateReadability(palette, scheme).tokens;
}

export function readabilityIssues(palette) {
  if (!palette || typeof palette !== "object") return [];
  const isPair = (palette.light || palette.dark) && !sanitizeHex(palette.bg);
  if (!isPair) return evaluateReadability(palette).issues;
  const issues = new Set();
  if (palette.light && typeof palette.light === "object") {
    for (const label of evaluateReadability(palette.light, "light").issues) issues.add(label);
  }
  if (palette.dark && typeof palette.dark === "object") {
    for (const label of evaluateReadability(palette.dark, "dark").issues) issues.add(label);
  }
  return [...issues];
}

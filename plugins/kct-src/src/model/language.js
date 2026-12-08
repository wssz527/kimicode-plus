import { analyzeMarkdownSegments } from "./segments.js";

const TARGET_LANGUAGES = ["zh", "en", "ja", "ko", "es", "fr", "de", "ru"];
const AUTO = "__auto__";
const LANGUAGE_LABELS = {
  zh: "简体中文",
  en: "English",
  ja: "日本語",
  ko: "한국어",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  ru: "Русский",
};
// 已经是目标语言的部分不送去翻译，省请求也避免译文被二次改写。
function isTargetLanguage(text, lang, { proseOnly = false } = {}) {
  const prose = proseOnly ? text : analyzeMarkdownSegments(text).pieces
    .filter(piece => !piece.skip)
    .map(piece => piece.text)
    .join("");
  const letters = prose.match(/\p{L}/gu) || [];
  if (!letters.length) return true;
  const count = pattern => (prose.match(pattern) || []).length;
  const han = count(/\p{Script=Han}/gu);
  const kana = count(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu);
  const hangul = count(/\p{Script=Hangul}/gu);
  const cyrillic = count(/\p{Script=Cyrillic}/gu);
  const latinWords = count(/\p{Script=Latin}+(?:['’-]\p{Script=Latin}+)*/gu);
  if (lang === "zh") {
    const foreign = letters.length - han - count(/\p{Script=Latin}/gu);
    return han > 0 && foreign === 0 && latinWords <= Math.max(1, Math.floor(han / 4));
  }
  if (lang === "ja") return kana > 0 && !hangul && !cyrillic && (han + kana) / letters.length >= 0.5;
  if (lang === "ko") return hangul > 0 && !kana && !cyrillic && (han + hangul) / letters.length >= 0.5;
  const commonWords = {
    en: "the this that these those is are was were be been being and or but with without for from into of to in on at by as it its we our you your i my can could will would should have has had not do does did let first then need check",
    es: "el la los las un una unos unas es son está están ser estar y o pero con sin para por del de al en como este esta estos estas que se su sus nosotros nuestro podemos puede debe hay primero luego verificar",
    fr: "le la les un une des est sont être et ou mais avec sans pour par du de au aux en dans sur ce cette ces qui que nous notre vous votre peut faut pas ne puis vérifier",
    de: "der die das ein eine eines ist sind war waren sein und oder aber mit ohne für von zu zum zur den dem des im in auf aus als diese dieser dieses wir unser können kann muss nicht dann prüfen",
    ru: "это этот эта эти для при или как что чтобы который которая которые мы вы они его её их не нет есть будет будут нужно можно сначала затем проверить",
  };
  if (!commonWords[lang] || han || kana || hangul ||
    (lang === "ru" ? cyrillic / letters.length < 0.8 || /[іїєґў]/iu.test(prose) : cyrillic)) return false;
  const words = prose.toLowerCase().match(/\p{L}+/gu) || [];
  const scores = Object.entries(commonWords).map(([language, vocabulary]) => {
    const known = new Set(vocabulary.split(" "));
    return [language, words.filter(word => known.has(word)).length];
  }).sort((a, b) => b[1] - a[1]);
  return scores[0][0] === lang && scores[0][1] >= 2 &&
    scores[0][1] >= words.length * 0.15 && scores[0][1] - scores[1][1] >= 2;
}

function targetFor(provider, lang) {
  if (provider === "google") return lang === "zh" ? "zh-CN" : lang;
  return lang === "zh" ? "zh-Hans" : lang;
}

function resolveTarget(settings) {
  if (settings.targetLanguage !== AUTO && TARGET_LANGUAGES.includes(settings.targetLanguage)) {
    return settings.targetLanguage;
  }
  const locale = (typeof navigator !== "undefined" ? navigator.language : "") ||
    document.documentElement.lang || "en";
  const base = String(locale).split("-")[0].toLowerCase();
  return TARGET_LANGUAGES.includes(base) ? base : "en";
}

export { TARGET_LANGUAGES, AUTO, LANGUAGE_LABELS, isTargetLanguage, targetFor, resolveTarget };

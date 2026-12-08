import {
  hslToRgb,
  relativeLuminance,
  rgbToHex,
  rgbToHsl,
} from "../model/contrast.js";
import {
  derivePaletteFromSeeds,
  normalizeSkin,
  sanitizeSkinId,
} from "../model/skin-schema.js";

// Pure pixel quantization: works on raw RGBA Uint8ClampedArray / Uint8Array so
// both browser Canvas and headless Node tests use the exact same algorithm.
export function extractPaletteFromPixels(rgbaData, width, height) {
  if (!rgbaData || !width || !height || rgbaData.length < 4) {
    return {
      scheme: "dark",
      avgLuminance: 0.2,
      dominantHex: "#1e293b",
      accentHex: "#3b82f6",
    };
  }

  const totalBuckets = new Map();
  const accentBuckets = new Map();
  let lumSum = 0;
  let visibleCount = 0;

  const stride = Math.max(1, Math.floor((width * height) / 2500));
  for (let px = 0; px < width * height; px += stride) {
    const idx = px * 4;
    const a = rgbaData[idx + 3];
    if (a < 100) continue;
    const r = rgbaData[idx];
    const g = rgbaData[idx + 1];
    const b = rgbaData[idx + 2];

    lumSum += relativeLuminance(r, g, b);
    visibleCount += 1;

    const qr = r >> 4;
    const qg = g >> 4;
    const qb = b >> 4;
    const key = (qr << 8) | (qg << 4) | qb;
    const bucket = totalBuckets.get(key) || { count: 0, r: 0, g: 0, b: 0 };
    bucket.count += 1;
    bucket.r += r;
    bucket.g += g;
    bucket.b += b;
    totalBuckets.set(key, bucket);

    const hsl = rgbToHsl(r, g, b);
    if (hsl.s >= 0.24 && hsl.l >= 0.16 && hsl.l <= 0.84) {
      const score = 1 + hsl.s * 2.4;
      const ab = accentBuckets.get(key) || { weight: 0, count: 0, r: 0, g: 0, b: 0 };
      ab.weight += score;
      ab.count += 1;
      ab.r += r;
      ab.g += g;
      ab.b += b;
      accentBuckets.set(key, ab);
    }
  }

  if (visibleCount === 0) {
    return {
      scheme: "dark",
      avgLuminance: 0.2,
      dominantHex: "#1e293b",
      accentHex: "#3b82f6",
    };
  }

  const avgLuminance = lumSum / visibleCount;
  const scheme = avgLuminance >= 0.44 ? "light" : "dark";

  let topDom = null;
  for (const bucket of totalBuckets.values()) {
    if (!topDom || bucket.count > topDom.count) topDom = bucket;
  }
  const domR = topDom ? Math.round(topDom.r / topDom.count) : 30;
  const domG = topDom ? Math.round(topDom.g / topDom.count) : 41;
  const domB = topDom ? Math.round(topDom.b / topDom.count) : 59;
  const dominantHex = rgbToHex(domR, domG, domB);

  let topAccent = null;
  for (const bucket of accentBuckets.values()) {
    if (!topAccent || bucket.weight > topAccent.weight) topAccent = bucket;
  }
  let accentHex;
  if (topAccent) {
    const ar = Math.round(topAccent.r / topAccent.count);
    const ag = Math.round(topAccent.g / topAccent.count);
    const ab = Math.round(topAccent.b / topAccent.count);
    const hsl = rgbToHsl(ar, ag, ab);
    const tuned = hslToRgb(hsl.h, Math.min(0.86, Math.max(0.48, hsl.s)), scheme === "light" ? 0.44 : 0.62);
    accentHex = rgbToHex(tuned.r, tuned.g, tuned.b);
  } else {
    const domHsl = rgbToHsl(domR, domG, domB);
    const tuned = hslToRgb((domHsl.h + 25) % 360, 0.64, scheme === "light" ? 0.45 : 0.6);
    accentHex = rgbToHex(tuned.r, tuned.g, tuned.b);
  }

  return {
    scheme,
    avgLuminance: Number(avgLuminance.toFixed(3)),
    dominantHex,
    accentHex,
  };
}

export function buildSkinFromExtractedColors({
  name,
  blobId,
  assetName,
  extracted,
} = {}) {
  const info = extracted || { scheme: "dark", dominantHex: "#1c2434", accentHex: "#4d8eff" };
  const domHsl = (() => {
    const r = Number.parseInt(info.dominantHex.slice(1, 3), 16) || 30;
    const g = Number.parseInt(info.dominantHex.slice(3, 5), 16) || 40;
    const b = Number.parseInt(info.dominantHex.slice(5, 7), 16) || 58;
    return rgbToHsl(r, g, b);
  })();

  const tintSat = Math.min(0.24, Math.max(0.05, domHsl.s * 0.45));
  const lightBgRgb = hslToRgb(domHsl.h, tintSat, 0.965);
  const darkBgRgb = hslToRgb(domHsl.h, Math.min(0.32, tintSat + 0.05), 0.11);
  const lightBg = rgbToHex(lightBgRgb.r, lightBgRgb.g, lightBgRgb.b);
  const darkBg = rgbToHex(darkBgRgb.r, darkBgRgb.g, darkBgRgb.b);

  const cleanName = String(name || assetName || "壁纸皮肤")
    .replace(/\.[a-z0-9]+$/i, "")
    .trim()
    .slice(0, 32) || "壁纸皮肤";

  const id = sanitizeSkinId(`photo-${cleanName}-${Date.now().toString(36).slice(-4)}`, `photo-${Date.now().toString(36)}`);
  const lightPalette = derivePaletteFromSeeds({
    bg: lightBg,
    accent: info.accentHex,
    text: "#181c24",
  }, "light");
  const darkPalette = derivePaletteFromSeeds({
    bg: darkBg,
    accent: info.accentHex,
    text: "#eef2f8",
  }, "dark");

  return normalizeSkin({
    id,
    name: cleanName,
    subtitle: `由壁纸自动取色生成（${info.scheme === "light" ? "浅色" : "深色"}基调，含对话阅读底板）`,
    author: "一图生皮",
    tier: "custom",
    tags: ["一图生皮", info.scheme === "light" ? "浅色" : "深色", "壁纸"],
    appearance: info.scheme,
    palette: {
      light: lightPalette,
      dark: darkPalette,
    },
    geometry: {
      radiusScale: "soft",
      composerStyle: "floating",
      bubbleStyle: "pill",
    },
    material: {
      surfaceStyle: "glass",
      sidebarOpacity: 80,
      panelOpacity: 84,
      composerOpacity: 86,
      readingPlate: true,
      readingPlateOpacity: 90,
      glassBlurPx: 14,
      homeExpressive: true,
    },
    wallpaper: {
      mode: "blob",
      procedural: "none",
      blobId: blobId || "",
      assetName: assetName || "",
      fit: "cover",
      focusX: 50,
      focusY: 32,
      opacity: 94,
      blurPx: 0,
      dimOpacity: info.scheme === "light" ? 18 : 26,
      vignette: 20,
    },
  });
}

export async function extractPaletteFromImageFile(file) {
  if (!file || typeof document === "undefined" || typeof URL === "undefined" || typeof Image === "undefined") {
    return { scheme: "dark", avgLuminance: 0.2, dominantHex: "#1c2434", accentHex: "#4d8eff" };
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("图片解码失败"));
      el.src = objectUrl;
    });
    const size = 48;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx2d = canvas.getContext?.("2d", { willReadFrequently: true });
    if (!ctx2d) {
      return { scheme: "dark", avgLuminance: 0.2, dominantHex: "#1c2434", accentHex: "#4d8eff" };
    }
    ctx2d.drawImage(img, 0, 0, size, size);
    const data = ctx2d.getImageData(0, 0, size, size).data;
    return extractPaletteFromPixels(data, size, size);
  } catch {
    return { scheme: "dark", avgLuminance: 0.2, dominantHex: "#1c2434", accentHex: "#4d8eff" };
  } finally {
    try {
      URL.revokeObjectURL(objectUrl);
    } catch {
      // ignore
    }
  }
}

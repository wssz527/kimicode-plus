import {
  ACTION_ALIASES,
  ACTION_ROW_HINTS,
  CODEX_11_ROWS,
  CODEX_9_ROWS,
  CODEX_ACTIVE_FRAMES,
  CODEX_STANDARD_COLS,
  CODEX_TILE_RATIO_MAX,
  CODEX_TILE_RATIO_MIN,
  clamp,
  clampInt,
  firstNonEmptyString,
} from "./constants.js";

export function parseMetaJson(rawText) {
  if (!rawText || typeof rawText !== "string") return null;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const out = {};
    if (typeof parsed.name === "string" && parsed.name.trim()) {
      out.name = parsed.name.trim().slice(0, 64);
    }
    const specRaw = firstNonEmptyString(parsed.spec, parsed.format, parsed.layout).toLowerCase();
    if (specRaw === "codex-9" || specRaw === "codex9" || specRaw === "9") {
      out.spec = "codex-9";
      out.rows = 9;
    } else if (specRaw === "codex-11" || specRaw === "codex11" || specRaw === "11") {
      out.spec = "codex-11";
      out.rows = 11;
    } else if (specRaw === "custom") {
      out.spec = "custom";
    }
    if (Number.isFinite(Number(parsed.rows)) && Number(parsed.rows) >= 1) {
      out.rows = clampInt(parsed.rows, 1, 24, 9);
      if (!out.spec) {
        out.spec = out.rows === 11 ? "codex-11" : (out.rows === 9 ? "codex-9" : "custom");
      }
    }
    const rawCols = parsed.cols ?? parsed.columns ?? parsed.framesPerRow;
    if (Number.isFinite(Number(rawCols)) && Number(rawCols) >= 1) {
      out.cols = clampInt(rawCols, 1, 32, 4);
    }
    const rawFps = parsed.fps ?? parsed.frameRate;
    if (Number.isFinite(Number(rawFps)) && Number(rawFps) >= 1) {
      out.fps = clampInt(rawFps, 1, 24, 8);
    }
    if (typeof parsed.image === "string" && parsed.image.trim()) {
      out.image = parsed.image.trim();
    } else if (typeof parsed.sheet === "string" && parsed.sheet.trim()) {
      out.image = parsed.sheet.trim();
    } else if (typeof parsed.file === "string" && parsed.file.trim()) {
      out.image = parsed.file.trim();
    }
    const rawMap = parsed.rowMap || parsed.rowsMap || parsed.animations;
    if (rawMap && typeof rawMap === "object" && !Array.isArray(rawMap)) {
      const cleanMap = {};
      for (const [k, v] of Object.entries(rawMap)) {
        const key = String(k || "").trim().toLowerCase();
        if (!key) continue;
        if (typeof v === "number" && Number.isFinite(v) && v >= 0) {
          cleanMap[key] = Math.floor(v);
        } else if (v && typeof v === "object" && Number.isFinite(Number(v.row))) {
          cleanMap[key] = Math.max(0, Math.floor(Number(v.row)));
        }
      }
      if (Object.keys(cleanMap).length > 0) out.rowMap = cleanMap;
    }
    return out;
  } catch {
    return null;
  }
}

export function detectStandardCodexLayout(naturalWidth, naturalHeight) {
  const w = Math.max(1, Number(naturalWidth) || 1);
  const h = Math.max(1, Number(naturalHeight) || 1);
  const tileW = w / CODEX_STANDARD_COLS;
  if (!Number.isInteger(tileW) || tileW < 8) return null;
  let best = null;
  for (const rows of [9, 11]) {
    const tileH = h / rows;
    if (!Number.isInteger(tileH) || tileH < 8) continue;
    const ratio = tileW / tileH;
    if (ratio < CODEX_TILE_RATIO_MIN || ratio > CODEX_TILE_RATIO_MAX) continue;
    const score = Math.abs(ratio - 1);
    if (!best || score < best.score) {
      best = { rows, cols: CODEX_STANDARD_COLS, tileW, tileH, ratio, score };
    }
  }
  return best;
}

export function inferColsForRows(w, h, rows) {
  const tileH = h / rows;
  if (tileH < 4) return 1;
  return clampInt(Math.round(w / tileH), 1, 32, 1);
}

export function inferSpriteGrid(naturalWidth, naturalHeight, hint = null) {
  const w = Math.max(1, Number(naturalWidth) || 1);
  const h = Math.max(1, Number(naturalHeight) || 1);
  const meta = hint && typeof hint === "object" ? hint : {};
  const standard = detectStandardCodexLayout(w, h);

  let spec = meta.spec === "codex-9" || meta.spec === "codex-11" || meta.spec === "custom"
    ? meta.spec
    : "auto";
  let rows = Number.isFinite(Number(meta.rows)) && Number(meta.rows) >= 1
    ? clampInt(meta.rows, 1, 24, 9)
    : 0;

  if (spec === "codex-9") {
    rows = 9;
  } else if (spec === "codex-11") {
    rows = 11;
  } else if (spec === "custom" && rows > 0) {
    // keep explicit custom rows
  } else if (standard) {
    spec = standard.rows === 9 ? "codex-9" : "codex-11";
    rows = standard.rows;
  } else if (h < 36) {
    spec = "custom";
    rows = 1;
  } else {
    const scoreRows = r => {
      const cellH = h / r;
      if (cellH < 4) return Number.POSITIVE_INFINITY;
      const rawCols = w / cellH;
      const rounded = Math.max(1, Math.round(rawCols));
      const aspectErr = Math.abs(rawCols - rounded) / rounded;
      const exactDivBonus = (h % r === 0) ? 0 : 0.06;
      const multiFramePenalty = rounded < 2 ? 0.15 : 0;
      return aspectErr + exactDivBonus + multiFramePenalty;
    };
    const s9 = scoreRows(9);
    const s11 = scoreRows(11);
    if (s11 + 0.015 < s9) {
      spec = "codex-11";
      rows = 11;
    } else {
      spec = "codex-9";
      rows = 9;
    }
  }

  let cols;
  const metaCols = Number.isFinite(Number(meta.cols)) && Number(meta.cols) >= 1
    ? clampInt(meta.cols, 1, 32, 1)
    : 0;
  if (spec === "codex-9" || spec === "codex-11") {
    if (metaCols > 0) {
      cols = metaCols;
    } else {
      const standardMatchesSpec = Boolean(
        standard
        && ((spec === "codex-9" && standard.rows === 9) || (spec === "codex-11" && standard.rows === 11)),
      );
      cols = standardMatchesSpec ? standard.cols : inferColsForRows(w, h, rows);
    }
  } else if (metaCols > 0) {
    cols = metaCols;
  } else {
    cols = inferColsForRows(w, h, rows);
  }
  const fps = clampInt(meta.fps, 1, 24, 8);

  return {
    spec: spec === "auto" ? (rows === 11 ? "codex-11" : "codex-9") : spec,
    rows,
    cols,
    fps,
    rowMap: meta.rowMap && typeof meta.rowMap === "object" ? meta.rowMap : null,
    name: typeof meta.name === "string" ? meta.name : "",
  };
}

export function normalizeLegacySheetSpec(savedSpec, savedCols, naturalWidth, naturalHeight) {
  if (savedSpec !== "codex-9") return null;
  const savedColsNum = Number(savedCols);
  if (Number.isFinite(savedColsNum) && savedColsNum >= 1 && savedColsNum !== CODEX_STANDARD_COLS) return null;
  const w = Math.max(0, Number(naturalWidth) || 0);
  const h = Math.max(0, Number(naturalHeight) || 0);
  if (w <= 0 || h <= 0) return null;
  const tileW = w / CODEX_STANDARD_COLS;
  const tileH = h / 11;
  if (!Number.isInteger(tileW) || tileW < 8 || !Number.isInteger(tileH) || tileH < 8) return null;
  const ratio = tileW / tileH;
  if (ratio < CODEX_TILE_RATIO_MIN || ratio > CODEX_TILE_RATIO_MAX) return null;
  return { spec: "codex-11", rows: 11, cols: CODEX_STANDARD_COLS };
}

export function createGridConfigCache() {
  const entries = new Map();
  let computeCount = 0;

  return {
    resolve(blobId, configVersion, saved, dims, onLegacyCorrection) {
      if (!blobId) return null;
      const w = Number(dims?.width) || 0;
      const h = Number(dims?.height) || 0;
      const existing = entries.get(blobId);
      if (existing && existing.version === configVersion && existing.width === w && existing.height === h) {
        return existing.grid;
      }
      computeCount += 1;
      let grid;
      if (saved) {
        const legacyFix = saved.userLockedSpec
          ? null
          : normalizeLegacySheetSpec(saved.spec, saved.cols, w, h);
        if (legacyFix) {
          const corrected = { ...saved, ...legacyFix };
          onLegacyCorrection?.(corrected);
          grid = inferSpriteGrid(w || 256, h || 288, corrected);
        } else {
          grid = inferSpriteGrid(w || 256, h || 288, saved);
        }
      } else if (w > 0 && h > 0) {
        grid = inferSpriteGrid(w, h);
      } else {
        grid = { spec: "codex-9", rows: 9, cols: CODEX_STANDARD_COLS, fps: 8, rowMap: null, name: "" };
      }
      entries.set(blobId, { version: configVersion, width: w, height: h, grid });
      return grid;
    },
    invalidate(blobId) {
      if (blobId) entries.delete(blobId);
      else entries.clear();
    },
    getComputeCount() {
      return computeCount;
    },
  };
}

export function resolveActionRow(action, config, facing = 1) {
  const rows = clampInt(config?.rows, 1, 24, 9);
  const spec = config?.spec || (rows === 11 ? "codex-11" : "codex-9");
  const normalizedAction = String(action || "idle").toLowerCase();
  const isCodexLayout = spec === "codex-9" || spec === "codex-11";
  const facingVal = Number(facing) < 0 ? -1 : 1;

  if (config?.rowMap && typeof config.rowMap === "object") {
    const aliases = ACTION_ALIASES[normalizedAction] || [normalizedAction];
    for (const alias of aliases) {
      if (Number.isFinite(config.rowMap[alias])) {
        return clamp(Math.floor(config.rowMap[alias]), 0, rows - 1);
      }
    }
  }

  if (!isCodexLayout) {
    return clamp(Math.max(0, ACTION_ROW_HINTS[normalizedAction] ?? 0), 0, rows - 1);
  }

  const layout = spec === "codex-11" ? CODEX_11_ROWS : CODEX_9_ROWS;
  let idx = layout.indexOf(normalizedAction);
  if (idx >= 0) {
    if (spec === "codex-9" && idx >= 9) idx = 0;
    return clamp(idx, 0, rows - 1);
  }

  const hint = ACTION_ROW_HINTS[normalizedAction];
  if (hint !== undefined && hint >= 0 && hint < rows) return hint;
  if (hint === -1) {
    const facingRow = facingVal < 0 ? "run-left" : "run-right";
    const facingIdx = layout.indexOf(facingRow);
    if (facingIdx >= 0) return clamp(facingIdx, 0, rows - 1);
  }
  return 0;
}

export function resolveActionFrameCount(action, config, facing = 1) {
  const rows = clampInt(config?.rows, 1, 24, 9);
  const spec = config?.spec || (rows === 11 ? "codex-11" : "codex-9");
  if (spec !== "codex-9" && spec !== "codex-11") {
    return Number.isFinite(Number(config?.cols)) ? clampInt(config.cols, 1, 32, 1) : 0;
  }
  const row = resolveActionRow(action, config, facing);
  const declared = CODEX_ACTIVE_FRAMES[row];
  if (!Number.isFinite(declared)) return 0;
  return Math.min(declared, clampInt(config?.cols, 1, 32, CODEX_STANDARD_COLS));
}

const BUILTIN_PALETTE_BASE = Object.freeze({
  K: "#1e293b",
  W: "#f8fafc",
  S: "#cbd5e1",
  E: "#fb7185",
  C: "#1783ff",
  D: "#0f5ec4",
  T: "#94a3b8",
  G: "#e2e8f0",
});

const ACTION_EYE_COLORS = Object.freeze({
  idle: "#38bdf8",
  walk: "#38bdf8",
  run: "#38bdf8",
  "run-right": "#38bdf8",
  "run-left": "#38bdf8",
  work: "#22d3ee",
  review: "#34d399",
  approve: "#f59e0b",
  wait: "#f59e0b",
  error: "#fb7185",
  fail: "#fb7185",
  sleep: "#818cf8",
  happy: "#34d399",
  jump: "#34d399",
  celebrate: "#facc15",
  drag: "#60a5fa",
  greet: "#38bdf8",
  wave: "#38bdf8",
  "look-a": "#38bdf8",
  "look-b": "#38bdf8",
});

export function normalizeBuiltinAction(action = "idle", facing = 1) {
  const raw = String(action || "idle").toLowerCase();
  const baseFacing = Number(facing) < 0 ? -1 : 1;
  switch (raw) {
    case "run-right":
      return { kind: "run", facing: 1 };
    case "run-left":
      return { kind: "run", facing: -1 };
    case "walk":
    case "run":
      return { kind: "run", facing: baseFacing };
    case "wave":
    case "greet":
      return { kind: "wave", facing: baseFacing };
    case "jump":
      return { kind: "jump", facing: baseFacing };
    case "happy":
    case "celebrate":
      return { kind: "happy", facing: baseFacing };
    case "fail":
    case "error":
      return { kind: "error", facing: baseFacing };
    case "wait":
    case "approve":
      return { kind: "approve", facing: baseFacing };
    case "review":
      return { kind: "review", facing: baseFacing };
    case "look-a":
      return { kind: "look", facing: 1 };
    case "look-b":
      return { kind: "look", facing: -1 };
    case "work":
    case "sleep":
    case "drag":
    case "idle":
      return { kind: raw, facing: baseFacing };
    default:
      return { kind: "idle", facing: baseFacing };
  }
}

const BODY_STAND_A = [
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWK...",
  "..KWWCDDDDCWWK..",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  "....KK....KK....",
  "....KK....KK....",
  "................",
];

const BODY_STAND_B = [
  "................",
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWK...",
  "..KWWCDDDDCWWK..",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  "....KK....KK....",
  "................",
];

const BODY_WALK_L = [
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWK...",
  "..KWWCDDDDCWWK..",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  "...KK......KK...",
  "..KK........KK..",
  "................",
];

const BODY_WALK_R = [
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWK...",
  "..KWWCDDDDCWWK..",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  ".....KK..KK.....",
  ".....KK..KK.....",
  "................",
];

const BODY_SLEEP = [
  "................",
  "................",
  "................",
  "................",
  "....KK....KK....",
  "...KWWK..KWWK...",
  "..KWWWEKKWEWWK..",
  "..KWWWWWWWWWWK..",
  ".KWWKKKKKKKKWWK.",
  ".KWWKBBBBBBKWWK.",
  ".KWWKKKKKKKKWWK.",
  ".KSWWCCCCCCWWSK.",
  ".KSSWGGGGGGWSSK.",
  "..KKKKKKKKKKKK..",
  "................",
  "................",
];

const BODY_DRAG = [
  "...KK......KK...",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  ".KKKWWCCCCWWKKK.",
  "KW.KWWCDDDDCW.WK",
  "...KWWGGGGGGK...",
  "...KSWGGGGWSK...",
  "....KSSWWSSK....",
  "....KK....KK....",
  "...KK......KK...",
  "................",
];

const BODY_GREET = [
  "....KK....KK....",
  "...KWWK..KWWK...",
  "...KWEKKKKWEK...",
  "..KWWWWWWWWWWK..",
  "..KWKKKKKKKKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKBBBBBBKWK..",
  "..KWKKKKKKKKWK..",
  "...KWWCCCCWWKKK.",
  "..KWWCDDDDCWWWK.",
  "..KWWGGGGGGWWK..",
  "..KSWGGGGGGWSK..",
  "...KSSWWWWSSK...",
  "....KK....KK....",
  "....KK....KK....",
  "................",
];

function px(ctx2d, x, y, w, h, color, unit) {
  ctx2d.fillStyle = color;
  ctx2d.fillRect(Math.round(x * unit), Math.round(y * unit), Math.ceil(w * unit), Math.ceil(h * unit));
}

export const BUILTIN_PETS = Object.freeze([
  { id: "classic", name: "小蓝", description: "系蓝围巾的小猫", palette: {} },
  { id: "doraemon", name: "哆啦 A 梦", description: "蓝色圆脑袋、红鼻子和口袋" },
  { id: "no-face", name: "无脸男", description: "戴白色面具，捧着一粒金子" },
  { id: "totoro", name: "龙猫", description: "头顶绿叶，肚子带着 V 形纹路" },
  { id: "mochi", name: "团子", description: "长耳朵的奶油小兔", palette: { W: "#fff7ed", S: "#fed7aa", C: "#f472b6", D: "#db2777", E: "#f9a8d4", G: "#ffffff", T: "#fdba74" } },
  { id: "spark", name: "闪闪", description: "薄荷绿的天线机器人", palette: { W: "#ccfbf1", S: "#99f6e4", C: "#14b8a6", D: "#0f766e", E: "#5eead4", G: "#f0fdfa", T: "#2dd4bf" } },
  { id: "ember", name: "橘子", description: "尖耳朵的橘色小狐狸", palette: { W: "#ffedd5", S: "#fdba74", C: "#f97316", D: "#c2410c", E: "#fb7185", G: "#fff7ed", T: "#ea580c" } },
]);

export function normalizeBuiltinVariant(value) {
  return BUILTIN_PETS.some(pet => pet.id === value) ? value : "classic";
}

function builtinTemplate(template, variant) {
  const source = [...template];
  const isSleep = template === BODY_SLEEP;
  const isDrag = template === BODY_DRAG;
  if (variant === "mochi") {
    if (isSleep || isDrag) return source;
    source[0] = "...KK......KK...";
    source[1] = "...KWK....KWK...";
    source[2] = "...KWK....KWK...";
    source[3] = "...KWEK..KWEK...";
    source[4] = "..KWWWKKKKWWWK..";
    source[5] = "..KWKKKKKKKKWK..";
  } else if (variant === "spark") {
    if (isSleep) {
      source[4] = "......KKKK......";
      source[5] = "....KKWWWWKK....";
      source[6] = "..KKWWWWWWWWKK..";
      source[7] = "..KWWWWWWWWWWK..";
    } else if (!isDrag) {
      source[0] = ".......KK.......";
      source[1] = "......KWWK......";
      source[2] = "..KKKKKKKKKKKK..";
      source[3] = "..KWWWWWWWWWWK..";
      source[4] = "..KWKKKKKKKKWK..";
    } else {
      source[0] = ".......KK.......";
      source[1] = "......KWWK......";
      source[2] = "..KKKKKKKKKKKK..";
    }
  } else if (variant === "ember") {
    if (isSleep || isDrag) return source;
    source[0] = "...KK......KK...";
    source[1] = "..KWWK....KWWK..";
    source[2] = "..KWEWKKKKWEWK..";
    source[3] = ".KWWWWWWWWWWWWK.";
    source[4] = ".KWKKKKKKKKKKWK.";
  }
  return source;
}

export const ARTWORK_FRAME_SIZE = 168;
export const ARTWORK_FRAME_COUNT = 4;
const ARTWORK_JUMP = [0, 0.06, 0.13, 0.16, 0.12, 0.05, 0, 0];

function drawIllustratedPet(ctx2d, width, height, artwork, variant, kind, frame, facing, reducedMotion, scheme) {
  const size = Math.min(width, height);
  const run = kind === "run";
  const sleep = kind === "sleep";
  const smiling = kind === "happy" || kind === "wave";
  const pose = sleep || smiling || (kind === "idle" && frame === 7) ? 1
    : run ? (frame % 4 < 2 ? 2 : 3) : 0;
  const lift = kind === "jump" || kind === "happy" ? ARTWORK_JUMP[frame]
    : run ? (frame % 2) * 0.04 : 0;
  const yScale = sleep ? 0.8 + (frame % 4 < 2 ? 0 : 0.025) : 1;
  const tilt = kind === "wave" || kind === "error" || kind === "drag"
    ? (frame % 4 < 2 ? -0.05 : 0.05) : 0;
  const naturalFacing = variant === "ember" ? -1 : 1;
  const mirror = (run || kind === "look") && facing !== naturalFacing;

  ctx2d.save();
  ctx2d.translate(width / 2, height / 2);
  if (kind !== "drag") {
    ctx2d.fillStyle = scheme === "dark" ? "rgba(0, 0, 0, 0.28)" : "rgba(36, 30, 53, 0.12)";
    ctx2d.beginPath();
    ctx2d.ellipse(0, size * 0.44, size * (0.26 - lift), size * 0.04, 0, 0, 2 * Math.PI);
    ctx2d.fill();
  }
  ctx2d.translate(0, size * ((1 - yScale) * 0.42 - lift));
  if (!reducedMotion && tilt) ctx2d.rotate(tilt);
  ctx2d.scale(mirror ? -1 : 1, yScale);
  ctx2d.imageSmoothingEnabled = true;
  ctx2d.imageSmoothingQuality = "high";
  ctx2d.drawImage(
    artwork,
    pose * ARTWORK_FRAME_SIZE,
    0,
    ARTWORK_FRAME_SIZE,
    ARTWORK_FRAME_SIZE,
    -size / 2,
    -size / 2,
    size,
    size,
  );
  ctx2d.restore();
}

function drawBuiltinProps(ctx2d, kind, f, reducedMotion, unit) {
  if (kind === "work") {
    const dotPhase = reducedMotion ? 0 : (f % 3);
    px(ctx2d, 7, 1, 1, 1, dotPhase === 0 ? "#22d3ee" : "#94a3b8", unit);
    px(ctx2d, 10, 1, 1, 1, dotPhase === 1 ? "#22d3ee" : "#94a3b8", unit);
    px(ctx2d, 13, 1, 1, 1, dotPhase === 2 ? "#22d3ee" : "#94a3b8", unit);
  } else if (kind === "review") {
    const bob = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.5);
    px(ctx2d, 14, 1 + bob, 5, 5, "#047857", unit);
    px(ctx2d, 15, 2 + bob, 3, 3, "#34d399", unit);
    px(ctx2d, 15.4, 3.2 + bob, 1, 1, "#ffffff", unit);
    px(ctx2d, 16.2, 3.8 + bob, 1, 1, "#ffffff", unit);
    px(ctx2d, 17, 2.5 + bob, 1, 1.4, "#ffffff", unit);
  } else if (kind === "approve") {
    const pulseY = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.6);
    px(ctx2d, 14, 1 + pulseY, 5, 5, "#b45309", unit);
    px(ctx2d, 15, 2 + pulseY, 3, 3, "#fbbf24", unit);
    px(ctx2d, 16, 2 + pulseY, 1, 2, "#1e293b", unit);
    px(ctx2d, 16, 4.3 + pulseY, 1, 0.8, "#1e293b", unit);
  } else if (kind === "error") {
    const sparkY = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.6);
    px(ctx2d, 14, 1 + sparkY, 5, 5, "#9f1239", unit);
    px(ctx2d, 15, 2 + sparkY, 3, 3, "#fb7185", unit);
    px(ctx2d, 16, 2 + sparkY, 1, 2, "#ffffff", unit);
    px(ctx2d, 16, 4.3 + sparkY, 1, 0.8, "#ffffff", unit);
  } else if (kind === "sleep") {
    const rise = reducedMotion ? 0 : ((f % 4) * 0.5);
    px(ctx2d, 13, 4 - rise, 2, 1, "#818cf8", unit);
    px(ctx2d, 14, 5 - rise, 1, 1, "#818cf8", unit);
    px(ctx2d, 13, 6 - rise, 2, 1, "#818cf8", unit);
    if (f % 4 >= 1 || reducedMotion) {
      px(ctx2d, 16, 2 - rise * 0.5, 2, 1, "#a5b4fc", unit);
      px(ctx2d, 16, 3 - rise * 0.5, 2, 1, "#a5b4fc", unit);
    }
  } else if (kind === "happy" || kind === "jump") {
    const floatY = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.8);
    px(ctx2d, 4, 1 + floatY, 1, 3, "#facc15", unit);
    px(ctx2d, 3, 2 + floatY, 3, 1, "#facc15", unit);
    if (kind === "happy") {
      px(ctx2d, 14, 1 + floatY, 1, 1, "#fb7185", unit);
      px(ctx2d, 16, 1 + floatY, 1, 1, "#fb7185", unit);
      px(ctx2d, 14, 2 + floatY, 3, 1, "#fb7185", unit);
      px(ctx2d, 15, 3 + floatY, 1, 1, "#fb7185", unit);
    } else {
      px(ctx2d, 15, 1 + floatY, 1, 3, "#38bdf8", unit);
      px(ctx2d, 14, 2 + floatY, 3, 1, "#38bdf8", unit);
    }
  } else if (kind === "wave") {
    const waveY = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.7);
    px(ctx2d, 15, 1.5 + waveY, 1, 3, "#38bdf8", unit);
    px(ctx2d, 14, 2.5 + waveY, 3, 1, "#38bdf8", unit);
  }
}

export function drawBuiltinPet(ctx2d, width, height, {
  action = "idle",
  frame = 0,
  facing = 1,
  reducedMotion = false,
  scheme = "light",
  variant = "classic",
  artwork = null,
} = {}) {
  ctx2d.clearRect(0, 0, width, height);
  ctx2d.imageSmoothingEnabled = false;

  const grid = 20;
  const unit = Math.min(width, height) / grid;
  const ox = (width - unit * grid) / 2;
  const oy = (height - unit * grid) / 2;

  const normalized = normalizeBuiltinAction(action, facing);
  const kind = normalized.kind;
  const effectiveFacing = normalized.facing;

  const f = reducedMotion ? 0 : (Math.abs(Math.floor(frame)) % 8);
  const builtinId = normalizeBuiltinVariant(variant);
  if (artwork) {
    drawIllustratedPet(ctx2d, width, height, artwork, builtinId, kind, f, effectiveFacing, reducedMotion, scheme);
    ctx2d.save();
    ctx2d.translate(ox, oy);
    drawBuiltinProps(ctx2d, kind, f, reducedMotion, unit);
    ctx2d.restore();
    return;
  }
  const eyeColor = ACTION_EYE_COLORS[String(action || "").toLowerCase()] || ACTION_EYE_COLORS[kind] || ACTION_EYE_COLORS.idle;
  const faceplate = scheme === "dark" ? "#0f172a" : "#1e293b";
  const palette = { ...BUILTIN_PALETTE_BASE, ...BUILTIN_PETS.find(pet => pet.id === builtinId).palette };

  let template = BODY_STAND_A;
  let offsetY = 3;
  let offsetX = 2;

  if (kind === "idle") {
    template = (f === 2 || f === 3 || f === 6 || f === 7) ? BODY_STAND_B : BODY_STAND_A;
  } else if (kind === "run") {
    template = f % 2 === 0 ? BODY_WALK_L : BODY_WALK_R;
    offsetY = f % 2 === 0 ? 2 : 3;
    offsetX = reducedMotion ? 2 : (f % 4 < 2 ? 2.4 : 1.8);
  } else if (kind === "work") {
    template = f % 4 < 2 ? BODY_STAND_A : BODY_STAND_B;
    offsetY = 3;
  } else if (kind === "review") {
    template = (f === 1 || f === 2 || f === 5 || f === 6) ? BODY_STAND_B : BODY_STAND_A;
    offsetY = f % 4 === 2 ? 2.6 : 3;
  } else if (kind === "approve") {
    template = f % 4 < 2 ? BODY_GREET : BODY_STAND_A;
    offsetY = f % 2 === 0 ? 2 : 3;
  } else if (kind === "error") {
    template = BODY_STAND_A;
    offsetX = reducedMotion ? 2 : (f % 2 === 0 ? 1.4 : 2.6);
    offsetY = f % 4 < 2 ? 2.7 : 3;
  } else if (kind === "sleep") {
    template = BODY_SLEEP;
    offsetY = (f >= 4 && !reducedMotion) ? 3.5 : 3;
  } else if (kind === "jump") {
    const jumpArc = [3, 1.8, 0.5, 0.9, 2.2, 3, 2.5, 3];
    const jumpIdx = reducedMotion ? 2 : f;
    template = jumpArc[jumpIdx] < 2.2 ? BODY_DRAG : (jumpIdx === 5 ? BODY_STAND_B : BODY_GREET);
    offsetY = jumpArc[jumpIdx];
  } else if (kind === "happy") {
    template = f % 2 === 0 ? BODY_GREET : BODY_STAND_A;
    offsetY = f % 2 === 0 ? 1.4 : 3;
  } else if (kind === "drag") {
    template = BODY_DRAG;
    offsetY = 2;
  } else if (kind === "wave") {
    template = f % 2 === 0 ? BODY_GREET : BODY_STAND_A;
    offsetY = f % 2 === 0 ? 2.3 : 3;
  } else if (kind === "look") {
    template = f % 4 < 2 ? BODY_STAND_A : BODY_STAND_B;
    offsetY = 3;
  }

  ctx2d.save();
  ctx2d.translate(ox, oy);

  if (kind !== "drag") {
    const shadowAlpha = scheme === "dark" ? 0.42 : 0.16;
    const shadowW = kind === "sleep" ? 12 : (offsetY < 1.4 ? 6 : (offsetY < 2.5 ? 8 : 10));
    const shadowX = (grid - shadowW) / 2;
    ctx2d.fillStyle = `rgba(15, 23, 42, ${shadowAlpha})`;
    ctx2d.fillRect(
      Math.round(shadowX * unit),
      Math.round(17.5 * unit),
      Math.round(shadowW * unit),
      Math.max(2, Math.round(1.3 * unit)),
    );
  }

  ctx2d.save();
  if (effectiveFacing < 0) {
    ctx2d.translate(grid * unit, 0);
    ctx2d.scale(-1, 1);
  }

  if (kind === "run" && !reducedMotion) {
    const dustX = f % 2 === 0 ? offsetX - 1.5 : offsetX - 0.5;
    px(ctx2d, Math.max(0, dustX), offsetY + 13, 1.5, 1, "#94a3b8", unit);
    px(ctx2d, Math.max(0, dustX - 1), offsetY + 11.5, 1, 1, "#cbd5e1", unit);
  }

  if (kind !== "sleep") {
    const tailWag = reducedMotion ? 0 : (kind === "run" || kind === "happy" || kind === "jump" ? (f % 2 === 0 ? -1 : 0) : (f % 4 < 2 ? 0 : -1));
    px(ctx2d, offsetX - 1, offsetY + 10 + tailWag, 2, 2, palette.K, unit);
    px(ctx2d, offsetX - 1, offsetY + 9 + tailWag, 1, 2, palette.W, unit);
    px(ctx2d, offsetX - 1, offsetY + 8 + tailWag, 1, 1, palette.C, unit);
  }

  const bodyTemplate = builtinTemplate(template, builtinId);
  for (let r = 0; r < bodyTemplate.length; r += 1) {
    const row = bodyTemplate[r];
    for (let c = 0; c < row.length; c += 1) {
      const ch = row[c];
      if (ch === ".") continue;
      const color = ch === "B" ? faceplate : palette[ch];
      if (!color) continue;
      px(ctx2d, offsetX + c, offsetY + r, 1, 1, color, unit);
    }
  }

  const eyeRow = template === BODY_STAND_B
    ? offsetY + 6
    : (template === BODY_SLEEP ? offsetY + 9 : offsetY + 5);
  const leftEyeX = offsetX + 6;
  const rightEyeX = offsetX + 9;

  if (kind === "sleep") {
    px(ctx2d, leftEyeX, eyeRow, 2, 1, eyeColor, unit);
    px(ctx2d, rightEyeX, eyeRow, 2, 1, eyeColor, unit);
  } else if (kind === "happy" || kind === "jump" || kind === "wave") {
    px(ctx2d, leftEyeX, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, leftEyeX + 1, eyeRow, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX, eyeRow, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX + 1, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, leftEyeX - 1, eyeRow + 1, 1, 1, "#fb7185", unit);
    px(ctx2d, rightEyeX + 2, eyeRow + 1, 1, 1, "#fb7185", unit);
  } else if (kind === "error") {
    px(ctx2d, leftEyeX, eyeRow, 1, 1, eyeColor, unit);
    px(ctx2d, leftEyeX + 1, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX + 1, eyeRow, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX, eyeRow + 1, 1, 1, eyeColor, unit);
  } else if (kind === "drag") {
    px(ctx2d, leftEyeX, eyeRow, 2, 2, eyeColor, unit);
    px(ctx2d, rightEyeX, eyeRow, 2, 2, eyeColor, unit);
    px(ctx2d, leftEyeX + 1, eyeRow, 1, 1, "#ffffff", unit);
    px(ctx2d, rightEyeX + 1, eyeRow, 1, 1, "#ffffff", unit);
  } else if (kind === "work") {
    const scanShift = reducedMotion ? 0 : (f % 4 < 2 ? 0 : 1);
    px(ctx2d, leftEyeX + scanShift, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, rightEyeX + scanShift, eyeRow + 1, 1, 1, eyeColor, unit);
    px(ctx2d, leftEyeX, eyeRow, 2, 1, "#0284c7", unit);
    px(ctx2d, rightEyeX, eyeRow, 2, 1, "#0284c7", unit);
  } else if (kind === "review") {
    const glance = reducedMotion ? 0 : (f % 4 === 1 ? 1 : (f % 4 === 3 ? -0.5 : 0));
    px(ctx2d, leftEyeX + glance, eyeRow, 1, 2, eyeColor, unit);
    px(ctx2d, rightEyeX + glance, eyeRow, 1, 2, eyeColor, unit);
    px(ctx2d, leftEyeX + glance, eyeRow, 1, 1, "#d1fae5", unit);
    px(ctx2d, rightEyeX + glance, eyeRow, 1, 1, "#d1fae5", unit);
  } else if (kind === "look") {
    const dx = reducedMotion ? 0 : (f % 4 < 2 ? 1 : 0);
    const dy = reducedMotion ? 0 : (f % 2 === 0 ? 0 : 0.6);
    px(ctx2d, leftEyeX + dx, eyeRow + dy, 1, 1.5, eyeColor, unit);
    px(ctx2d, rightEyeX + dx, eyeRow + dy, 1, 1.5, eyeColor, unit);
  } else {
    const blinking = !reducedMotion && kind === "idle" && f === 7;
    if (blinking) {
      px(ctx2d, leftEyeX, eyeRow + 1, 2, 1, eyeColor, unit);
      px(ctx2d, rightEyeX, eyeRow + 1, 2, 1, eyeColor, unit);
    } else {
      px(ctx2d, leftEyeX, eyeRow, 1, 2, eyeColor, unit);
      px(ctx2d, rightEyeX + 1, eyeRow, 1, 2, eyeColor, unit);
      px(ctx2d, leftEyeX, eyeRow, 1, 1, "#e0f2fe", unit);
      px(ctx2d, rightEyeX + 1, eyeRow, 1, 1, "#e0f2fe", unit);
    }
  }

  ctx2d.restore();
  drawBuiltinProps(ctx2d, kind, f, reducedMotion, unit);
  ctx2d.restore();
}

export function drawSpriteFrame(ctx2d, width, height, sheetSource, {
  action = "idle",
  frame = 0,
  facing = 1,
  config = null,
  reducedMotion = false,
  activeFrames = 0,
  trimFrames = 0,
} = {}) {
  ctx2d.clearRect(0, 0, width, height);
  if (!sheetSource || !sheetSource.width || !sheetSource.height) return;

  const grid = config || inferSpriteGrid(sheetSource.width, sheetSource.height);
  const rows = clampInt(grid.rows, 1, 24, 9);
  const cols = clampInt(grid.cols, 1, 32, 4);
  const normalizedAction = String(action || "idle").toLowerCase();
  const isCodexLayout = grid.spec === "codex-9" || grid.spec === "codex-11";
  const rowIndex = resolveActionRow(normalizedAction, grid, facing);

  let maxCol = cols;
  const declaredFrames = activeFrames > 0
    ? activeFrames
    : (isCodexLayout ? resolveActionFrameCount(normalizedAction, grid, facing) : 0);
  if (declaredFrames > 0) maxCol = Math.min(cols, declaredFrames);
  if (trimFrames > 0) maxCol = Math.min(maxCol, trimFrames);
  if (maxCol < 1) maxCol = 1;

  const colIndex = reducedMotion
    ? Math.min(1, maxCol) - 1
    : (Math.abs(Math.floor(frame)) % maxCol);

  const sw = sheetSource.width / cols;
  const sh = sheetSource.height / rows;
  const sx = colIndex * sw;
  const sy = rowIndex * sh;

  const scale = Math.min(width / sw, height / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (width - dw) / 2;
  const dy = (height - dh) / 2;

  const rowIsDedicatedLeft = isCodexLayout && rowIndex === 2;
  const rowIsDedicatedRight = isCodexLayout && rowIndex === 1;
  let shouldFlipX = false;
  if (normalizedAction === "run-left") {
    shouldFlipX = !rowIsDedicatedLeft;
  } else if (normalizedAction === "run-right") {
    shouldFlipX = false;
  } else if (rowIsDedicatedLeft || rowIsDedicatedRight) {
    shouldFlipX = false;
  } else {
    shouldFlipX = facing < 0;
  }

  ctx2d.save();
  ctx2d.imageSmoothingEnabled = sw > 128 || sh > 128;
  if (shouldFlipX) {
    ctx2d.translate(width, 0);
    ctx2d.scale(-1, 1);
  }
  ctx2d.drawImage(sheetSource, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx2d.restore();
}

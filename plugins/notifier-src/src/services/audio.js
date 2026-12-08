import { clampInt } from "../model/config.js";

export const MAX_BLOB_FILE_BYTES = 8 * 1024 * 1024;
export const DEFAULT_BLOB_QUOTA_BYTES = 32 * 1024 * 1024;
const AUDIO_CLEANUP_SAFETY_MS = 120000;
const AUDIO_PLAY_START_TIMEOUT_MS = 2500;
const BLOB_NAME_PREFIX = "sounds/";
export const BUILTIN_SOUNDS = Object.freeze([
  {
    id: "none",
    label: "静音",
    desc: "不播放提示音",
  },
  {
    id: "builtin:chime",
    label: "清铃（chime）",
    desc: "清脆双音铃声，适合任务完成提醒",
  },
  {
    id: "builtin:soft-chord",
    label: "柔和和弦（soft-chord）",
    desc: "轻柔大七和弦，适合额度恢复与长任务完成",
  },
  {
    id: "builtin:alert-double",
    label: "双音警示（alert-double）",
    desc: "清晰双脉冲提示音，适合审批等待与报错中断",
  },
]);
const BUILTIN_SOUND_MAP = Object.freeze(
  Object.fromEntries(BUILTIN_SOUNDS.map(item => [item.id, item])),
);

const ALLOWED_AUDIO_MIMES = Object.freeze({
  "audio/mpeg": "audio/mpeg",
  "audio/mp3": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  "audio/wav": "audio/wav",
  "audio/x-wav": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/vnd.wave": "audio/wav",
  "audio/ogg": "audio/ogg",
  "application/ogg": "audio/ogg",
  "audio/webm": "audio/webm",
  "audio/mp4": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/m4a": "audio/mp4",
});

const EXT_TO_AUDIO_MIME = Object.freeze({
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
  ".m4a": "audio/mp4",
});
const BASE64_BYTE_CHUNK = 3 * 8192;
const MAX_AUDIO_SLOTS = 2;
const MAX_PENDING_BLOB_READS = 6;

export function bytesToBase64(bytes) {
  const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (typeof data.toBase64 === "function") return data.toBase64();
  const parts = [];
  for (let i = 0; i < data.length; i += BASE64_BYTE_CHUNK) {
    parts.push(globalThis.btoa(String.fromCharCode(...data.subarray(i, i + BASE64_BYTE_CHUNK))));
  }
  return parts.join("");
}

export function base64ToBytes(base64) {
  const encoded = String(base64 ?? "").replace(/\s+/g, "");
  if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(encoded);
  const padding = encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0;
  const bytes = new Uint8Array(Math.max(0, Math.floor(encoded.length * 3 / 4) - padding));
  const chunk = BASE64_BYTE_CHUNK * 4 / 3;
  let offset = 0;
  for (let i = 0; i < encoded.length; i += chunk) {
    const binary = globalThis.atob(encoded.slice(i, i + chunk));
    for (let j = 0; j < binary.length; j++) bytes[offset++] = binary.charCodeAt(j);
  }
  return bytes;
}

export function resolveAudioMime(fileName, rawType) {
  const normalizedRaw = typeof rawType === "string"
    ? rawType.split(";")[0].trim().toLowerCase()
    : "";
  if (normalizedRaw && ALLOWED_AUDIO_MIMES[normalizedRaw]) {
    return ALLOWED_AUDIO_MIMES[normalizedRaw];
  }
  const name = typeof fileName === "string" ? fileName.trim().toLowerCase() : "";
  const dotIdx = name.lastIndexOf(".");
  if (dotIdx >= 0) {
    const ext = name.slice(dotIdx);
    if (EXT_TO_AUDIO_MIME[ext]) return EXT_TO_AUDIO_MIME[ext];
  }
  return "";
}

export function sanitizeBlobFileName(rawName) {
  const base = String(rawName ?? "sound.mp3")
    .replace(/[\\/\x00-\x1f\x7f]+/g, "_")
    .replace(/^\.+/, "")
    .trim();
  const safe = base || `sound_${Date.now()}.mp3`;
  const maxBaseLen = 180;
  return `${BLOB_NAME_PREFIX}${safe.slice(0, maxBaseLen)}`;
}

export function displayBlobName(name) {
  const s = typeof name === "string" ? name.trim() : "";
  return s.startsWith(BLOB_NAME_PREFIX) ? s.slice(BLOB_NAME_PREFIX.length) : s;
}
async function readFileAsBytes(file) {
  if (typeof file?.arrayBuffer === "function") {
    const buf = await file.arrayBuffer();
    return new Uint8Array(buf);
  }
  if (typeof FileReader !== "undefined") {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result));
      reader.onerror = () => reject(new Error("读取本地音频文件失败"));
      reader.readAsArrayBuffer(file);
    });
  }
  throw new Error("当前环境无法读取本地文件");
}

function createAudioPlayer(ctx) {
  let audioCtx = null;
  let disposed = false;
  let pendingBlobReads = 0;
  const slots = new Set();

  const stopped = () => ({ played: false, label: "播放已停止" });

  function stop() {
    for (const slot of [...slots]) {
      slot.canceled = true;
      slot.resolveStop(false);
      slot.stop?.();
      slots.delete(slot);
    }
  }

  function waitForStart(promise, slot) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("音频播放启动超时")), AUDIO_PLAY_START_TIMEOUT_MS);
    });
    return Promise.race([promise, timeout, slot.stopped]).finally(() => clearTimeout(timer));
  }

  async function playBuiltin(soundId, volume, slot) {
    const Ctor = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (typeof Ctor !== "function") throw new Error("当前运行环境不支持 Web Audio API");
    if (!audioCtx || audioCtx.state === "closed") audioCtx = new Ctor();
    const liveAc = audioCtx;
    if (liveAc.state === "suspended") await waitForStart(liveAc.resume(), slot);
    if (slot.canceled) return stopped();

    const label = BUILTIN_SOUND_MAP[soundId]?.label || BUILTIN_SOUND_MAP["builtin:chime"].label;
    const master = liveAc.createGain();
    const peak = 0.34 * volume;
    master.gain.setValueAtTime(1, liveAc.currentTime);
    master.connect(liveAc.destination);

    const now = liveAc.currentTime;
    const tones = new Set();
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      slots.delete(slot);
      for (const tone of tones) tone();
      master.disconnect();
    };
    slot.stop = cleanup;
    const scheduleTone = ({ freq, start, duration, type = "sine", gainScale = 1, attack = 0.012 }) => {
      const osc = liveAc.createOscillator();
      const gain = liveAc.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + start);
      const level = Math.max(0.0001, peak * gainScale);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.linearRampToValueAtTime(level, now + start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + duration);
      osc.connect(gain);
      gain.connect(master);
      const release = () => {
        osc.onended = null;
        if (slot.canceled) { try { osc.stop(); } catch {} }
        osc.disconnect();
        gain.disconnect();
        tones.delete(release);
        if (!tones.size) cleanup();
      };
      tones.add(release);
      osc.onended = release;
      osc.start(now + start);
      osc.stop(now + start + duration + 0.02);
    };

    if (soundId === "builtin:soft-chord") {
      [349.23, 440.0, 523.25, 659.25].forEach((freq, idx) => {
        scheduleTone({ freq, start: idx * 0.055, duration: 0.72, gainScale: 0.52, attack: 0.03 });
      });
    } else if (soundId === "builtin:alert-double") {
      scheduleTone({ freq: 880.0, start: 0.0, duration: 0.14, type: "triangle", gainScale: 0.85 });
      scheduleTone({ freq: 1174.66, start: 0.11, duration: 0.16, gainScale: 0.9 });
      scheduleTone({ freq: 880.0, start: 0.32, duration: 0.14, type: "triangle", gainScale: 0.85 });
      scheduleTone({ freq: 1174.66, start: 0.43, duration: 0.22, gainScale: 0.95 });
    } else {
      scheduleTone({ freq: 1046.5, start: 0.0, duration: 0.34, gainScale: 0.85 });
      scheduleTone({ freq: 2093.0, start: 0.0, duration: 0.18, type: "triangle", gainScale: 0.22 });
      scheduleTone({ freq: 1318.51, start: 0.14, duration: 0.44, gainScale: 0.9 });
    }
    return { played: true, label };
  }

  async function playBlob(blobId, volume, slot) {
    if (!ctx?.storage?.blobs?.get) throw new Error("当前环境无法读取自定义铃声");
    let data;
    pendingBlobReads += 1;
    try {
      data = await ctx.storage.blobs.get(blobId);
    } catch (error) {
      if (slot.canceled) return stopped();
      throw error;
    } finally {
      pendingBlobReads = Math.max(0, pendingBlobReads - 1);
    }
    if (slot.canceled) return stopped();
    if (typeof data?.dataBase64 !== "string") throw new Error("未找到对应的自定义音频文件");
    if (data.dataBase64.length > Math.ceil(MAX_BLOB_FILE_BYTES / 3) * 4) throw new Error("音频超过 8 MiB 上限");
    if (typeof Audio !== "function" || typeof URL.createObjectURL !== "function") {
      throw new Error("当前运行环境不支持自定义铃声播放");
    }
    const label = displayBlobName(data.name) || blobId;
    const url = URL.createObjectURL(new Blob([base64ToBytes(data.dataBase64)], { type: data.contentType || "audio/mpeg" }));
    data = null;
    let audio;
    let playbackTimer;
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      slots.delete(slot);
      clearTimeout(playbackTimer);
      slot.resolveStop(false);
      if (audio) {
        audio.removeEventListener("ended", cleanup);
        audio.removeEventListener("error", cleanup);
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        audio = null;
      }
      URL.revokeObjectURL(url);
    };
    slot.stop = cleanup;
    try {
      audio = new Audio(url);
      audio.volume = volume;
      audio.addEventListener("ended", cleanup, { once: true });
      audio.addEventListener("error", cleanup, { once: true });
      playbackTimer = setTimeout(cleanup, AUDIO_CLEANUP_SAFETY_MS);
      const played = await waitForStart(Promise.resolve(audio.play()).then(() => true), slot);
      return { played, label };
    } catch (error) {
      cleanup();
      throw error;
    }
  }

  function start(soundId, volumePct, { replaceExisting = false } = {}) {
    const volume = clampInt(volumePct, 0, 100, 70) / 100;
    if (disposed || !soundId || soundId === "none" || volume === 0) {
      return { accepted: false, result: Promise.resolve({ played: false, label: "静音" }) };
    }
    const isBlob = soundId.startsWith("blob:");
    if (replaceExisting) stop();
    if (slots.size >= MAX_AUDIO_SLOTS || (isBlob && pendingBlobReads >= MAX_PENDING_BLOB_READS)) {
      return { accepted: false, result: Promise.resolve({ played: false, label: "提示音播放已达上限，请稍后重试。" }) };
    }
    const slot = { canceled: false, stop: null, resolveStop: null };
    slot.stopped = new Promise(resolve => { slot.resolveStop = resolve; });
    slots.add(slot);
    const playback = isBlob
      ? playBlob(soundId.slice(5), volume, slot)
      : playBuiltin(soundId, volume, slot);
    const result = playback.catch(error => {
      slot.canceled = true;
      slot.stop?.();
      slots.delete(slot);
      throw error;
    }).finally(() => {
      if (!slot.stop) slots.delete(slot);
    });
    return { accepted: true, result };
  }

  function play(soundId, volumePct, options) {
    return start(soundId, volumePct, options).result;
  }

  function dispose() {
    disposed = true;
    stop();
    slots.clear();
    void audioCtx?.close().catch(() => {});
    audioCtx = null;
  }

  return { start, play, stop, dispose };
}

export { BUILTIN_SOUND_MAP, readFileAsBytes, createAudioPlayer };

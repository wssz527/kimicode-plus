function getAudioContextCtor() {
  return globalThis.AudioContext || globalThis.webkitAudioContext || null;
}

export function createSoundEngine() {
  let audioCtx = null;
  let disposed = false;

  function ensureAudioContext() {
    if (disposed) return null;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!audioCtx) {
      try {
        audioCtx = new Ctor();
      } catch {
        return null;
      }
    }
    if (audioCtx.state === "suspended" && typeof audioCtx.resume === "function") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playSynthNotes(notes, volume = 0.5) {
    const ctx = ensureAudioContext();
    if (!ctx) return false;
    const masterGain = Math.min(0.45, Math.max(0.02, volume * 0.32));
    const baseTime = ctx.currentTime + 0.01;

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = note.type || "sine";
      osc.frequency.setValueAtTime(note.freq, baseTime + (note.offset || 0));
      if (note.freqEnd) {
        osc.frequency.exponentialRampToValueAtTime(
          Math.max(40, note.freqEnd),
          baseTime + (note.offset || 0) + (note.dur || 0.09),
        );
      }
      const start = baseTime + (note.offset || 0);
      const dur = note.dur || 0.09;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(masterGain * (note.gain || 1), start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    }
    return true;
  }

  function playPresetCue(preset, eventKind, volumePct = 50) {
    const vol = Math.min(1, Math.max(0, Number(volumePct) / 100));
    if (vol <= 0 || preset === "none") return false;

    if (preset === "retro-qq") {
      switch (eventKind) {
        case "start": // crisp wooden knock x2
          return playSynthNotes([
            { type: "triangle", freq: 340, freqEnd: 165, offset: 0, dur: 0.055, gain: 0.9 },
            { type: "triangle", freq: 370, freqEnd: 175, offset: 0.095, dur: 0.055, gain: 0.9 },
          ], vol);
        case "complete": // classic cheerful two-step retro chime
          return playSynthNotes([
            { type: "sine", freq: 660, freqEnd: 880, offset: 0, dur: 0.07, gain: 0.85 },
            { type: "sine", freq: 880, freqEnd: 1046, offset: 0.09, dur: 0.11, gain: 0.95 },
          ], vol);
        case "approval": // crisp urgent triple pip
          return playSynthNotes([
            { type: "square", freq: 920, offset: 0, dur: 0.055, gain: 0.45 },
            { type: "square", freq: 1180, offset: 0.085, dur: 0.055, gain: 0.45 },
            { type: "square", freq: 920, offset: 0.17, dur: 0.065, gain: 0.45 },
          ], vol);
        case "error": // short low tone
          return playSynthNotes([
            { type: "sawtooth", freq: 240, freqEnd: 150, offset: 0, dur: 0.15, gain: 0.45 },
          ], vol);
        default:
          return false;
      }
    }

    if (preset === "soft-chime") {
      switch (eventKind) {
        case "start":
          return playSynthNotes([
            { type: "sine", freq: 523.25, offset: 0, dur: 0.12, gain: 0.65 },
          ], vol);
        case "complete":
          return playSynthNotes([
            { type: "sine", freq: 587.33, offset: 0, dur: 0.14, gain: 0.7 },
            { type: "sine", freq: 880, offset: 0.11, dur: 0.22, gain: 0.75 },
          ], vol);
        case "approval":
          return playSynthNotes([
            { type: "sine", freq: 784, offset: 0, dur: 0.1, gain: 0.75 },
            { type: "sine", freq: 1046.5, offset: 0.12, dur: 0.16, gain: 0.8 },
          ], vol);
        case "error":
          return playSynthNotes([
            { type: "triangle", freq: 330, freqEnd: 247, offset: 0, dur: 0.18, gain: 0.65 },
          ], vol);
        default:
          return false;
      }
    }

    return false;
  }

  function playCustomBlobUrl(url, volumePct = 50) {
    if (!url || disposed || typeof Audio === "undefined") return false;
    try {
      const audio = new Audio(url);
      audio.volume = Math.min(1, Math.max(0, Number(volumePct) / 100));
      void audio.play?.()?.catch?.(() => {});
      return true;
    } catch {
      return false;
    }
  }

  function triggerCue(skin, eventKind, { muted = false, assetUrls = null, force = false } = {}) {
    if (disposed || (!force && muted)) return false;
    const sound = skin?.sound;
    if (!sound || (!force && !sound.enabled)) return false;

    if (!force) {
      if (eventKind === "start" && !sound.onStart) return false;
      if (eventKind === "complete" && !sound.onComplete) return false;
      if (eventKind === "approval" && !sound.onApproval) return false;
      if (eventKind === "error" && !sound.onError) return false;
    }

    if (sound.preset === "custom" && assetUrls) {
      const alias = `sound-${eventKind}`;
      const url = typeof assetUrls.get === "function" ? assetUrls.get(alias) : assetUrls[alias];
      if (url) return playCustomBlobUrl(url, sound.volume);
    }
    return playPresetCue(sound.preset === "custom" ? "soft-chime" : sound.preset, eventKind, sound.volume);
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    if (audioCtx && typeof audioCtx.close === "function") {
      audioCtx.close().catch(() => {});
    }
    audioCtx = null;
  }

  return {
    playPresetCue,
    triggerCue,
    dispose,
  };
}

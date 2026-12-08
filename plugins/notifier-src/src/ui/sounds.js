import { clampInt } from "../model/config.js";
import { BUILTIN_SOUNDS, BUILTIN_SOUND_MAP, DEFAULT_BLOB_QUOTA_BYTES, displayBlobName } from "../services/audio.js";
import { el, createSvg, ICONS, formatBytes, inlineConfirmation } from "./dom.js";

export function createSoundsPane({ doc, state, soundsPane, setMasterVolume, previewSound, uploadAudioFile, deleteBlobAudio }) {
    function buildSoundOptions(doc, currentSoundId) {
      const opts = BUILTIN_SOUNDS.map(item => el(doc, "option", {
        value: item.id,
        text: item.label,
      }));
      for (const blob of state.blobs.items) {
        opts.push(el(doc, "option", {
          value: `blob:${blob.id}`,
          text: `自定义：${displayBlobName(blob.name)}`,
        }));
      }
      if (
        currentSoundId
        && !BUILTIN_SOUND_MAP[currentSoundId]
        && !state.blobs.items.some(b => `blob:${b.id}` === currentSoundId)
      ) {
        opts.push(el(doc, "option", {
          value: currentSoundId,
          text: "已移除的自定义音频",
        }));
      }
      return opts;
    }
    function renderSoundsPane() {
      const volValueLabel = el(doc, "span", {
        class: "nt-slider-val",
        text: `${state.config.audio.masterVolume}%`,
      });
      const volumeCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-card-top" }, [
          el(doc, "div", { class: "nt-card-title-row" }, [
            createSvg(doc, ICONS.volume, 14),
            el(doc, "h3", { class: "nt-sec-title", text: "总音量控制" }),
          ]),
          el(doc, "span", { class: "nt-sec-sub", text: "同时作用于内置与自定义提示音" }),
        ]),
        el(doc, "div", { class: "nt-slider-row" }, [
          el(doc, "input", {
            type: "range",
            min: "0",
            max: "100",
            step: "1",
            class: "nt-slider",
            "aria-label": "提示音总音量",
            value: String(state.config.audio.masterVolume),
            onInput: e => {
              const v = clampInt(e.target.value, 0, 100, 70);
              state.config.audio.masterVolume = v;
              volValueLabel.textContent = `${v}%`;
            },
            onChange: e => {
              void setMasterVolume(e.target.value);
            },
          }),
          volValueLabel,
        ]),
      ]);

      const builtinCard = el(doc, "div", { class: "nt-card" }, [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "内置提示音" }),
          el(doc, "span", { class: "nt-sec-sub", text: "即开即用" }),
        ]),
        el(doc, "div", { class: "nt-list" }, BUILTIN_SOUNDS.filter(s => s.id !== "none").map(sound => (
          el(doc, "div", { class: "nt-row" }, [
            el(doc, "div", { class: "nt-row-main" }, [
              el(doc, "span", { class: "nt-row-title", text: sound.label }),
              el(doc, "span", { class: "nt-row-sub", text: sound.desc }),
            ]),
            el(doc, "button", {
              type: "button",
              class: "nt-btn is-xs",
              onClick: () => { void previewSound(sound.id); },
            }, [createSvg(doc, ICONS.play, 11), "试听"]),
          ])
        ))),
      ]);

      const quotaBytes = Math.max(1, state.blobs.quotaBytes || DEFAULT_BLOB_QUOTA_BYTES);
      const usedPct = Math.min(100, Math.round((state.blobs.totalBytes / quotaBytes) * 100));
      const fillClass = usedPct >= 90 ? "is-danger" : (usedPct >= 70 ? "is-warn" : "");

      const fileInput = el(doc, "input", {
        type: "file",
        accept: ".mp3,.wav,.ogg,.webm,.m4a,audio/*",
        class: "nt-file-input",
        onChange: e => {
          const picked = e.target.files?.[0];
          e.target.value = "";
          if (picked) void uploadAudioFile(picked);
        },
      });

      const blobChildren = [
        fileInput,
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "我的自定义铃声" }),
          el(doc, "button", {
            type: "button",
            class: "nt-btn is-primary is-xs",
            disabled: !state.blobs.supported || state.uploadingBlob,
            onClick: () => fileInput.click(),
          }, [createSvg(doc, ICONS.upload, 12), state.uploadingBlob ? "导入中…" : "导入本地音频"]),
        ]),
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "span", {
            class: "nt-sec-sub",
            text: `已用空间：${formatBytes(state.blobs.totalBytes)} / ${formatBytes(quotaBytes)}（${usedPct}%）`,
          }),
          el(doc, "span", { class: "nt-sec-sub", text: `${state.blobs.items.length} 个铃声` }),
        ]),
        el(doc, "div", { class: "nt-quota-bar", "aria-label": "自定义铃声存储空间" }, [
          el(doc, "div", { class: `nt-quota-fill ${fillClass}`, style: `width:${usedPct}%` }),
        ]),
        el(doc, "p", { class: "nt-hint", text: "支持 mp3 / wav / ogg / webm / m4a，单个 ≤ 8 MB，总空间 32 MB；导入后可在「规则」页绑定到任意提醒。" }),
      ];

      if (!state.blobs.supported) {
        blobChildren.push(
          el(doc, "div", { class: "nt-test-res is-error", text: "当前环境暂不支持保存自定义铃声。" }),
        );
      } else if (state.blobs.loading && state.blobs.items.length === 0) {
        blobChildren.push(el(doc, "p", { class: "nt-hint", text: "正在加载自定义铃声…" }));
      } else if (state.blobs.items.length === 0) {
        blobChildren.push(
          el(doc, "div", { class: "nt-empty" }, [
            el(doc, "strong", { text: "还没有自定义铃声" }),
            el(doc, "p", { text: "点击上方「导入本地音频」上传喜欢的提示音，支持随时试听与删除。" }),
          ]),
        );
      } else {
        blobChildren.push(
          el(doc, "div", { class: "nt-list" }, state.blobs.items.map(item => {
            const label = displayBlobName(item.name);
            return el(doc, "div", { class: "nt-row" }, [
              el(doc, "div", { class: "nt-row-main" }, [
                el(doc, "span", { class: "nt-row-title", text: label }),
                el(doc, "span", {
                  class: "nt-row-sub",
                  text: `${item.contentType || "audio"} · ${formatBytes(item.size)}`,
                }),
              ]),
              el(doc, "div", { class: "nt-actions" }, [
                el(doc, "button", {
                  type: "button",
                  class: "nt-btn is-xs",
                  onClick: () => { void previewSound(`blob:${item.id}`); },
                }, [createSvg(doc, ICONS.play, 11), "试听"]),
                inlineConfirmation(doc, { button: "删除", prompt: "删除此铃声并恢复相关规则的默认铃声？", confirm: "确认删除", icons: ICONS.trash, run: () => deleteBlobAudio(item.id, label) }),
              ]),
            ]);
          })),
        );
      }

      soundsPane.replaceChildren(
        volumeCard,
        builtinCard,
        el(doc, "div", { class: "nt-card" }, blobChildren),
      );
    }

  return { buildSoundOptions, renderSoundsPane };
}

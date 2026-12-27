import { BARK_LEVELS, CHANNEL_TYPES, CHANNEL_TYPE_MAP } from "../model/config.js";
import { EVENT_TYPES, EVENT_TYPE_MAP } from "../model/events.js";
import { describeChannelTarget, channelCanSend } from "../services/vault.js";
import { el, createSvg, ICONS, inlineConfirmation } from "./dom.js";

export function createChannelPane({ doc, state, channelsPane, actions, testSingleChannel, openPanel, previewSound, bump }) {
    const { switchChannelDraftType, saveChannelDraft, cancelEditChannel, startEditChannel, toggleChannelEnabled, deleteChannel } = actions;

  const editorSlot = el(doc, "div", { class: "nt-slot" });
  const channelList = el(doc, "div", { class: "nt-slot" });
  channelsPane.append(editorSlot, channelList);
  let editor;
  let syncCards = [];

  function syncVault() {
    editor?.sync();
    for (const update of syncCards) update();
  }

  function discardEditor() {
    const hadEditor = Boolean(editor);
    editor?.wipe();
    editor = undefined;
    editorSlot.replaceChildren();
    return hadEditor;
  }

    function buildChannelEditor() {
      const draft = state.channelDraft;
      const typeMeta = CHANNEL_TYPE_MAP[draft.type] || CHANNEL_TYPE_MAP.custom;
      const isNew = state.editingChannelId === "__new__";
      const keepPlaceholder = "留空则保留已加密保存的凭据";
      const vaultBadge = el(doc, "span", { class: "nt-pill", role: "status" });
      const credentialBadge = el(doc, "span", { class: "nt-pill" });
      const statusRow = el(doc, "div", { class: "nt-chip-row" }, [vaultBadge, credentialBadge]);
      const credentialHint = el(doc, "p", { class: "nt-hint" });
      const credentialFields = [];
      const error = el(doc, "div", { class: "nt-test-res is-error", role: "alert" });
      let attemptedSecretSave = false;

      function needsSecretSave() {
        if (isNew || draft.type !== draft.originalType || !channelCanSend(draft)) return true;
        return credentialFields.some(({ key }) => Boolean(String(draft[key] || "").trim()));
      }

      function credentialField(label, key, flag, placeholder) {
        const caption = el(doc, "span", { class: "nt-label" });
        const input = el(doc, "input", {
          type: "password", class: "nt-input is-mono", autocomplete: "off", value: draft[key] || "",
          onInput: event => { draft[key] = event.target.value; },
        });
        credentialFields.push({ caption, input, key, flag, label, placeholder });
        return el(doc, "label", { class: "nt-field" }, [caption, input]);
      }

      const fields = [
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "span", { class: "nt-label", text: "渠道模板" }),
          el(doc, "div", { class: "nt-tpl-grid" }, CHANNEL_TYPES.map(t => el(doc, "button", {
            type: "button",
            class: "nt-tpl-btn",
            "aria-pressed": draft.type === t.id ? "true" : "false",
            text: t.label,
            onClick: () => switchChannelDraftType(t.id),
          }))),
          el(doc, "p", { class: "nt-hint", text: typeMeta.hint }),
          statusRow,
          credentialHint,
        ]),
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "label", { class: "nt-label", text: "渠道名称" }),
          el(doc, "input", {
            type: "text",
            class: "nt-input",
            placeholder: `例如：研发群${typeMeta.shortLabel}机器人`,
            value: draft.name,
            onInput: e => { draft.name = e.target.value; },
          }),
        ]),
      ];

      if (draft.type === "telegram") {
        fields.push(
          credentialField("Bot Token", "botToken", "hasBotToken", "数字 ID:密钥"),
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "目标 Chat ID" }),
            el(doc, "input", {
              type: "text",
              class: "nt-input is-mono",
              placeholder: "例如：-1001234567890 或 123456789",
              value: draft.chatId,
              onInput: e => { draft.chatId = e.target.value; },
            }),
          ]),
        );
      } else {
        fields.push(
          credentialField("HTTPS 推送地址", "url", "hasUrl", typeMeta.placeholder),
        );
      }

      if (draft.type === "feishu") {
        fields.push(
          el(doc, "div", { class: "nt-grid2" }, [
            el(doc, "div", { class: "nt-field" }, [
              el(doc, "label", { class: "nt-label", text: "消息格式" }),
              el(doc, "select", {
                class: "nt-select",
                value: draft.feishuMsgType,
                onChange: e => { draft.feishuMsgType = e.target.value === "text" ? "text" : "interactive"; },
              }, [
                el(doc, "option", { value: "interactive", text: "交互卡片（interactive）" }),
                el(doc, "option", { value: "text", text: "纯文本（text）" }),
              ]),
            ]),
            credentialField("签名密钥（可选）", "secret", "hasSecret", "留空则不加签"),
          ]),
        );
      } else if (draft.type === "dingtalk") {
        fields.push(
          credentialField("签名密钥（可选）", "secret", "hasSecret", "留空则不加签"),
        );
      } else if (draft.type === "bark") {
        fields.push(
          el(doc, "div", { class: "nt-grid2" }, [
            el(doc, "div", { class: "nt-field" }, [
              el(doc, "label", { class: "nt-label", text: "分组 group（可选）" }),
              el(doc, "input", {
                type: "text",
                class: "nt-input",
                placeholder: "默认 KimiCode+",
                value: draft.barkGroup,
                onInput: e => { draft.barkGroup = e.target.value; },
              }),
            ]),
            el(doc, "div", { class: "nt-field" }, [
              el(doc, "label", { class: "nt-label", text: "铃声 sound（可选）" }),
              el(doc, "input", {
                type: "text",
                class: "nt-input",
                placeholder: "例如：minuet / bell",
                value: draft.barkSound,
                onInput: e => { draft.barkSound = e.target.value; },
              }),
            ]),
          ]),
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "label", { class: "nt-label", text: "通知级别 level（可选）" }),
            el(doc, "select", {
              class: "nt-select",
              value: draft.barkLevel,
              onChange: e => { draft.barkLevel = e.target.value; },
            }, BARK_LEVELS.map(lv => el(doc, "option", { value: lv.value, text: lv.label }))),
          ]),
        );
      } else if (draft.type === "custom") {
        fields.push(
          el(doc, "div", { class: "nt-field" }, [
            el(doc, "span", { class: "nt-label", text: "发送给接口的示例数据" }),
            el(doc, "pre", {
              class: "nt-code",
              text: JSON.stringify({
                source: "kimicode-plus",
                event: "turn_completed",
                title: "长任务回合已完成",
                summary: "本轮任务已完成，耗时 1 分 12 秒。",
                sessionId: "sess_...",
                timestamp: "2026-12-03T08:30:00.000Z",
              }, null, 2),
            }),
          ]),
        );
      }

      fields.push(
        el(doc, "div", { class: "nt-field" }, [
          el(doc, "span", { class: "nt-label", text: "订阅事件" }),
          el(doc, "div", { class: "nt-check-grid" }, EVENT_TYPES.map(ev => el(doc, "label", { class: "nt-check-row" }, [
            el(doc, "input", {
              type: "checkbox",
              checked: draft.events.includes(ev.id),
              onChange: e => {
                if (e.target.checked) {
                  if (!draft.events.includes(ev.id)) draft.events.push(ev.id);
                } else {
                  draft.events = draft.events.filter(id => id !== ev.id);
                }
              },
            }),
            ev.label,
          ]))),
        ]),
      );

      const save = el(doc, "button", {
        type: "button",
        class: "nt-btn is-primary",
        onClick: async () => {
          attemptedSecretSave = needsSecretSave();
          await saveChannelDraft();
          if (editor?.draft === draft) sync();
        },
      });
      const cancel = el(doc, "button", { type: "button", class: "nt-btn", text: "取消", onClick: cancelEditChannel });
      fields.push(error, el(doc, "div", { class: "nt-actions" }, [save, cancel]));

      const node = el(doc, "div", { class: "nt-card is-editor" }, [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "strong", { text: isNew ? "新增推送渠道" : `编辑渠道：${draft.name || "未命名"}` }),
          el(doc, "span", { class: "nt-sec-sub", text: "通过本地加密通道发送，保护你的密钥" }),
        ]),
        ...fields,
      ]);
      const sync = () => {
        const vaultChecked = state.vaultLoaded || state.vaultError;
        const showVaultNotice = attemptedSecretSave && vaultChecked && !state.vaultUnlocked;
        const canSend = channelCanSend(draft);
        vaultBadge.hidden = !showVaultNotice;
        vaultBadge.className = "nt-pill is-warn";
        vaultBadge.textContent = state.vaultError ? "密钥保护暂不可用" : "请先解锁密钥保护";
        credentialBadge.hidden = !canSend;
        credentialBadge.textContent = canSend ? `已保存密钥 · ${describeChannelTarget(draft)}` : "";
        statusRow.hidden = vaultBadge.hidden && credentialBadge.hidden;
        credentialHint.hidden = !showVaultNotice || Boolean(state.channelFormError);
        credentialHint.textContent = state.vaultError
          ? "当前无法保存渠道密钥，本地提示音和过滤规则仍可直接设置。"
          : "请先解锁密钥保护再保存渠道，本地提示音和过滤规则仍可直接设置。";
        for (const { caption, input, key, flag, label, placeholder } of credentialFields) {
          const stored = draft[flag];
          caption.textContent = stored ? `${label}（已保存）` : label;
          input.placeholder = stored ? keepPlaceholder : placeholder;
          if (draft[key] === undefined && input.value) input.value = "";
          if (input.value !== (draft[key] || "")) input.value = draft[key] || "";
          input.readOnly = state.saving;
        }
        save.disabled = state.saving;
        cancel.disabled = state.saving;
        save.textContent = state.saving ? "保存中…" : isNew ? "保存渠道" : "更新渠道";
        error.hidden = !state.channelFormError;
        error.textContent = state.channelFormError;
      };
      const wipe = () => { for (const { input } of credentialFields) input.value = ""; };
      return { node, draft, type: draft.type, sync, wipe };
    }

    function renderChannelsPane() {
      const draft = state.channelDraft;
      if (editor?.draft !== draft || editor?.type !== draft?.type) {
        discardEditor();
        if (draft) {
          editor = buildChannelEditor();
          editorSlot.append(editor.node);
        }
      }
      syncCards = [];
      syncVault();
      const nodes = [
        el(doc, "div", { class: "nt-sec-head" }, [
          el(doc, "h3", { class: "nt-sec-title", text: "推送渠道" }),
          state.channelDraft
            ? null
            : el(doc, "button", {
              type: "button",
              class: "nt-btn is-primary is-xs",
              onClick: () => startEditChannel(null),
            }, [createSvg(doc, ICONS.plus, 12), "添加渠道"]),
        ]),
      ];

      if (state.config.channels.length === 0 && !state.channelDraft) {
        nodes.push(
          el(doc, "div", { class: "nt-empty" }, [
            el(doc, "strong", { text: "还没有添加推送渠道" }),
            el(doc, "p", { text: "先试听本地铃声。需要在手机或群里收到提醒时，再添加飞书、钉钉、Telegram、Bark 或自定义渠道。" }),
            el(doc, "div", { class: "nt-actions" }, [
              el(doc, "button", { type: "button", class: "nt-btn is-primary", onClick: () => {
                openPanel("sounds", false);
                void previewSound("builtin:chime");
              } }, [createSvg(doc, ICONS.play, 12), "试听本地铃声"]),
              el(doc, "button", { type: "button", class: "nt-btn", onClick: () => {
                openPanel("rules", false);
              } }, "设置提醒规则"),
            ]),
          ]),
        );
      } else {
        for (const ch of state.config.channels) {
          const typeMeta = CHANNEL_TYPE_MAP[ch.type] || CHANNEL_TYPE_MAP.custom;
          const testRes = state.testResults.get(ch.id);
          const eventChips = (ch.events || []).map(evId => (
            el(doc, "span", { class: "nt-chip", text: EVENT_TYPE_MAP[evId]?.label || evId })
          ));
          const target = el(doc, "div", { class: "nt-url-preview" });
          const signature = el(doc, "span", { class: "nt-chip", text: "HMAC 加签" });
          eventChips.push(signature);
          const syncCredential = () => {
            target.textContent = describeChannelTarget(ch);
            signature.hidden = !(ch.hasSecret && (ch.type === "feishu" || ch.type === "dingtalk"));
          };
          syncCards.push(syncCredential);
          syncCredential();
          if (ch.type === "feishu") {
            eventChips.push(el(doc, "span", { class: "nt-chip", text: ch.feishuMsgType === "text" ? "纯文本" : "卡片" }));
          }
          if (ch.type === "bark" && ch.barkLevel) {
            eventChips.push(el(doc, "span", { class: "nt-chip", text: ch.barkLevel }));
          }

          nodes.push(
            el(doc, "div", { class: `nt-card ${ch.enabled ? "" : "is-muted"}` }, [
              el(doc, "div", { class: "nt-card-top" }, [
                el(doc, "div", { class: "nt-card-title-row" }, [
                  el(doc, "span", { class: "nt-pill is-accent", text: typeMeta.shortLabel }),
                  el(doc, "span", { class: "nt-card-title", text: ch.name || "未命名渠道" }),
                ]),
                el(doc, "label", { class: "nt-switch" }, [
                  el(doc, "span", { class: "nt-switch-text", text: ch.enabled ? "已启用" : "已停用" }),
                  el(doc, "input", {
                    type: "checkbox",
                    role: "switch",
                    class: "ekdp-p-switch",
                    checked: ch.enabled,
                    "aria-label": `启用 ${ch.name}`,
                    onChange: e => { void toggleChannelEnabled(ch.id, e.target.checked); },
                  }),
                ]),
              ]),
              target,
              el(doc, "div", { class: "nt-chip-row" }, eventChips),
              testRes
                ? el(doc, "div", {
                  class: `nt-test-res ${testRes.testing ? "" : (testRes.ok ? "is-ok" : "is-error")}`,
                  role: testRes.ok === false ? "alert" : "status",
                  text: testRes.testing
                    ? testRes.summary
                    : `${testRes.ok ? "成功" : "失败"}${testRes.status ? ` · HTTP ${testRes.status}` : ""} · ${testRes.summary}${testRes.ok ? "" : "。核对渠道配置或解锁凭据库后重新测试。"}`,
                })
                : null,
              el(doc, "div", { class: "nt-actions" }, [
                el(doc, "button", {
                  type: "button",
                  class: "nt-btn is-xs",
                  disabled: Boolean(testRes?.testing),
                  onClick: () => { void testSingleChannel(ch.id); },
                }, [createSvg(doc, ICONS.send, 12), testRes?.testing ? "发送中…" : "发送测试推送"]),
                el(doc, "button", {
                  type: "button",
                  class: "nt-btn is-xs",
                  onClick: () => startEditChannel(ch),
                }, [createSvg(doc, ICONS.edit, 12), "编辑"]),
                inlineConfirmation(doc, { button: "删除", prompt: "删除此渠道和已存凭据？", confirm: "确认删除", icons: ICONS.trash, run: () => deleteChannel(ch.id) }),
              ]),
            ]),
          );
        }
      }

      channelList.replaceChildren(...nodes);
    }

  return { renderChannelsPane, syncVault, discardEditor };
}

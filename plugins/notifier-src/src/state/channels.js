import { normalizeChannel, validateChannelDraft, generateId, MAX_CHANNELS, clearChannelCredentialFields, wipeChannelDraft, configSnapshot } from "../model/config.js";
import { EVENT_TYPES } from "../model/events.js";
import { applyChannelSummary, channelHasCredential } from "../services/vault.js";

export function createChannelActions({ state, isDisposed, bump, refreshVaultStatus, coreRequest, persistConfig, setNotice, errorText }) {
  const deleting = new Set();

  function startEditChannel(channel = null) {
    if (state.saving || deleting.has(channel?.id)) return;
    wipeChannelDraft(state.channelDraft);
    state.channelFormError = "";
    void refreshVaultStatus();
    if (channel) {
      state.editingChannelId = channel.id;
      state.channelDraft = normalizeChannel(channel);
    } else {
      state.editingChannelId = "__new__";
      state.channelDraft = normalizeChannel({
        id: generateId("ch"),
        name: "",
        type: "feishu",
        enabled: true,
        events: EVENT_TYPES.map(e => e.id),
      });
    }
    bump("channels");
  }

  function cancelEditChannel() {
    wipeChannelDraft(state.channelDraft);
    state.editingChannelId = null;
    state.channelDraft = null;
    state.channelFormError = "";
    bump("channels");
  }

  async function saveChannelDraft() {
    if (isDisposed() || !state.channelDraft || state.saving || deleting.has(state.channelDraft.id)) return;
    const draft = state.channelDraft;
    state.saving = true;
    state.channelFormError = "";
    bump("channels");
    try {
      await refreshVaultStatus();
      if (isDisposed() || state.channelDraft !== draft) return;
      if (!state.vaultUnlocked) {
        state.channelFormError = "请先在凭据页解锁凭据库，再保存渠道。";
        return;
      }
      const checked = validateChannelDraft(draft);
      if (!checked.ok) {
        state.channelFormError = checked.error;
        return;
      }
      const nextCh = checked.channel;
      const previous = state.config.channels.find(item => item.id === nextCh.id);
      if (!previous && state.config.channels.length >= MAX_CHANNELS) {
        state.channelFormError = `最多支持配置 ${MAX_CHANNELS} 个推送渠道，请先删除不需要的渠道再新增。`;
        return;
      }
      const replace = (channels, replacement) => channels.some(item => item.id === replacement.id)
        ? channels.map(item => item.id === replacement.id ? replacement : item)
        : [...channels, replacement];
      configSnapshot(state.config, replace(state.config.channels, nextCh));
      const secretInput = checked.secretInput || {};
      const saveParams = {
        channelId: nextCh.id,
        type: nextCh.type,
      };
      if (typeof secretInput.url === "string" && secretInput.url) saveParams.url = secretInput.url;
      if (typeof secretInput.botToken === "string" && secretInput.botToken) saveParams.botToken = secretInput.botToken;
      if (typeof secretInput.secret === "string" && secretInput.secret) saveParams.secret = secretInput.secret;
      if (secretInput.clearSecret === true) saveParams.clearSecret = true;
      let saveRes;
      try {
        saveRes = await coreRequest("notify.channel.save", saveParams);
      } finally {
        wipeChannelDraft(saveParams);
        wipeChannelDraft(secretInput);
      }
      if (isDisposed()) return;
      const summary = saveRes?.channel;
      if (summary) applyChannelSummary(nextCh, summary);
      if (state.channelDraft === draft) {
        wipeChannelDraft(draft);
        applyChannelSummary(draft, summary || nextCh);
        draft.originalType = nextCh.type;
        bump("vault");
      }
      await persistConfig(config => {
        if (!config.channels.some(item => item.id === nextCh.id) && config.channels.length >= MAX_CHANNELS) {
          throw new Error(`最多支持配置 ${MAX_CHANNELS} 个推送渠道，请先删除不需要的渠道再新增。`);
        }
        return { ...config, channels: replace(config.channels, nextCh) };
      });
      if (isDisposed()) return;
      if (state.channelDraft === draft) cancelEditChannel();
      void refreshVaultStatus();
      setNotice("ok", `已保存推送渠道「${nextCh.name}」，凭据已加密写入凭据库。`);
      bump("header", "tabs", "channels");
    } catch (err) {
      if (!isDisposed()) {
        state.channelFormError = `保存失败：${errorText(err)}`;
        bump("channels");
      }
    } finally {
      state.saving = false;
      if (!isDisposed()) bump("channels");
    }
  }

  function switchChannelDraftType(typeId) {
    const draft = state.channelDraft;
    if (!draft || draft.type === typeId || state.saving) return;
    draft.type = typeId;
    clearChannelCredentialFields(draft);
    const channel = state.config.channels.find(item => item.id === draft.id);
    if (typeId === draft.originalType && channel) {
      applyChannelSummary(draft, channel);
      state.channelFormError = "";
    } else {
      state.channelFormError = "渠道类型已切换，请重新填写新类型的地址或 Bot Token 后保存。";
    }
    bump("channels");
  }

  async function toggleChannelEnabled(channelId, enabled) {
    if (isDisposed()) return;
    try {
      const write = persistConfig(config => ({
        ...config,
        channels: config.channels.map(ch => (ch.id === channelId ? { ...ch, enabled: Boolean(enabled) } : ch)),
      }));
      bump("header", "tabs", "channels");
      await write;
    } catch (err) {
      setNotice("error", `保存渠道状态失败：${errorText(err)}`);
    }
  }

  async function deleteChannel(channelId) {
    if (isDisposed() || state.saving || deleting.has(channelId)) return;
    const target = state.config.channels.find(ch => ch.id === channelId);
    if (!target) return;
    deleting.add(channelId);
    let removed = null;
    let removedIndex = -1;
    let configRemoved = false;
    let credentialsCleared = false;
    try {
      await refreshVaultStatus();
      if (isDisposed()) return;
      const current = state.config.channels.find(ch => ch.id === channelId);
      if (!current) return;
      const hasCredential = channelHasCredential(current);
      if ((!state.vaultLoaded || !state.vaultUnlocked) && hasCredential) {
        setNotice("warn", "此渠道保存有加密凭据。请先解锁凭据库，再确认删除。");
        return;
      }
      removed = { ...current, events: [...(current.events || [])] };
      removedIndex = state.config.channels.findIndex(ch => ch.id === channelId);
      await persistConfig(config => ({
        ...config,
        channels: config.channels.filter(ch => ch.id !== channelId),
      }));
      configRemoved = true;
      if (state.vaultUnlocked) {
        await coreRequest("notify.channel.delete", { channelId });
      }
      credentialsCleared = true;
      if (isDisposed()) return;
      state.testResults.delete(channelId);
      if (state.editingChannelId === channelId) cancelEditChannel();
      setNotice("ok", `已删除推送渠道「${target.name}」。`);
    } catch (err) {
      if (isDisposed()) return;
      let restored = false;
      if (configRemoved && !credentialsCleared && removed) {
        try {
          await persistConfig(config => {
            if (config.channels.some(ch => ch.id === channelId)) return config;
            const channels = [...config.channels];
            channels.splice(Math.min(removedIndex, channels.length), 0, removed);
            return { ...config, channels };
          });
          restored = true;
        } catch {
          if (!state.config.channels.some(ch => ch.id === channelId)) {
            const channels = [...state.config.channels];
            channels.splice(Math.min(removedIndex, channels.length), 0, removed);
            state.config = { ...state.config, channels };
          }
        }
      }
      if (configRemoved && !credentialsCleared) {
        setNotice("error", restored
          ? `清理渠道凭据失败，渠道配置已恢复，可重试：${errorText(err)}`
          : `清理渠道凭据失败，渠道恢复写入失败，请重试：${errorText(err)}`);
      } else {
        setNotice("error", `删除渠道失败，渠道仍可重试：${errorText(err)}`);
      }
    } finally {
      deleting.delete(channelId);
      if (!isDisposed()) bump("header", "tabs", "channels", "vault");
    }
  }

  return { startEditChannel, cancelEditChannel, saveChannelDraft, switchChannelDraftType, toggleChannelEnabled, deleteChannel };
}

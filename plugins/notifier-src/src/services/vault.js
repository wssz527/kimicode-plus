

function tailMask(raw) {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!s) return "****";
  if (s.length <= 4) return "****";
  return `…${s.slice(-4)}`;
}

export function describeChannelTarget(channel) {
  if (!channel || typeof channel !== "object") return "--";
  const type = channel.type;
  if (type === "telegram") {
    return channel.hasBotToken
      ? `api.telegram.org${channel.chatId ? ` · Chat ${tailMask(channel.chatId)}` : ""}`
      : "Telegram 凭据未保存";
  }
  if (channel.host) {
    return channel.hasUrl ? `${channel.host}${channel.hasSecret ? " · 已加签" : ""}` : "凭据未保存";
  }
  return channel.hasUrl ? "已加密保存" : "凭据未保存";
}

export function applyChannelSummary(channel, summary) {
  channel.hasUrl = Boolean(summary?.hasUrl);
  channel.hasBotToken = Boolean(summary?.hasBotToken);
  channel.hasSecret = Boolean(summary?.hasSecret);
  channel.host = typeof summary?.host === "string" ? summary.host : "";
}

export function channelHasCredential(channel) {
  return Boolean(channel?.hasUrl || channel?.hasBotToken || channel?.hasSecret);
}

export function channelCanSend(channel) {
  return channel.type === "telegram" ? channel.hasBotToken : channel.hasUrl;
}

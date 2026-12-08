const CAPABILITY_LABELS = {
  image_in: "图片",
  video_in: "视频",
  tool_use: "工具",
  thinking: "思考",
  always_thinking: "始终思考",
};

export function normalizeModelOptions(payload) {
  const items = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray(payload.items)
      ? payload.items
      : [];
  const out = [];
  const seen = new Set();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const full = String(raw.model || raw.id || "").trim();
    if (!full) continue;
    const declared = String(raw.provider || "").trim();
    const slashIdx = full.indexOf("/");
    const splitProvider = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(0, slashIdx).trim() : "";
    const splitModel = slashIdx > 0 && slashIdx < full.length - 1 ? full.slice(slashIdx + 1) : full;
    const provider = declared || splitProvider;
    const model = declared
      ? (full.startsWith(`${declared}/`) ? full.slice(declared.length + 1).trim() : full)
      : splitModel.trim();
    if (!model) continue;
    const key = provider ? `${provider}/${model}` : model;
    if (seen.has(key)) continue;
    seen.add(key);
    const displayName = String(raw.displayName || raw.display_name || raw.name || key).trim() || key;
    const rawCaps = Array.isArray(raw.capabilities) ? raw.capabilities : [];
    const capLabels = [];
    for (const cap of rawCaps) {
      if (typeof cap !== "string" || !cap) continue;
      const mapped = CAPABILITY_LABELS[cap] || cap;
      if (!capLabels.includes(mapped)) capLabels.push(mapped);
    }
    const labelParts = [displayName];
    if (provider) labelParts.push(provider);
    if (capLabels.length > 0) labelParts.push(capLabels.join(" · "));
    out.push({
      key,
      provider,
      model,
      displayName,
      label: labelParts.join(" · "),
    });
  }
  out.sort((a, b) => a.displayName.localeCompare(b.displayName, "zh-Hans-CN"));
  return out;
}

export function resolveEffectiveDefaultModel(entries, preferredDefault) {
  const keys = entries.map((item) => item.key.trim()).filter(Boolean);
  if (keys.length === 0) return "";
  const trimmedDefault = String(preferredDefault ?? "").trim();
  if (trimmedDefault && keys.includes(trimmedDefault)) return trimmedDefault;
  return keys[0];
}

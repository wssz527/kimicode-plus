export function parseIntInRange(text, min, max) {
  const trimmed = String(text ?? "").trim();
  if (!/^-?\d+$/.test(trimmed)) return null;
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num < min || num > max) return null;
  return num;
}

export function validateNumberInput(savedValue, text, min, max, unit) {
  const trimmed = String(text ?? "").trim();
  if (savedValue === "" && trimmed === "") return null;
  if (trimmed === "") return `不能留空，请填写 ${min}–${max} 之间的整数（单位：${unit}）。`;
  if (parseIntInRange(trimmed, min, max) === null) {
    return `请填写 ${min}–${max} 之间的整数（单位：${unit}）。`;
  }
  return null;
}

export function validatePoolEntries(entries) {
  const keys = entries.map((item) => item.key.trim()).filter(Boolean);
  if (keys.length !== entries.length) return "每一行都要选择模型，或移除空行。";
  if (new Set(keys).size !== keys.length) return "同一个模型只能出现一次。";
  return null;
}

export function reorderList(entries, sourceId, targetId, position) {
  const fromIndex = entries.findIndex((item) => item.id === sourceId);
  const toIndex = entries.findIndex((item) => item.id === targetId);
  if (fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return entries;
  const next = entries.slice();
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return entries;
  const rawTarget = position === "after" ? toIndex + 1 : toIndex;
  const insertIndex = fromIndex < rawTarget ? rawTarget - 1 : rawTarget;
  next.splice(Math.max(0, Math.min(next.length, insertIndex)), 0, moved);
  return next;
}

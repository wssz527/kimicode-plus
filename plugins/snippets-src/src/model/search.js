export function searchPrompts(items, query, category = "全部", rankUses = false) {
  const q = query.trim().toLowerCase();
  return items.filter(item => (category === "全部" || category === item.category)
    && (!q || `${item.title} ${item.category} ${item.tags.join(" ")} ${item.body}`.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || (rankUses ? b.useCount - a.useCount : 0) || b.updatedAt - a.updatedAt);
}

export function searchBookmarks(items, query, tag) {
  const q = query.trim().toLowerCase();
  return items.filter(item => (tag === "全部" || item.tags.includes(tag))
    && (!q || `${item.sessionTitle} ${item.note} ${item.tags.join(" ")} ${item.excerpt}`.toLowerCase().includes(q)));
}

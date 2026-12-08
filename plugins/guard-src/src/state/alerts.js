export function retainUncoveredAlerts(previous, observed, covered) {
  const next = new Map(observed.map(alert => [alert.id, alert]));
  for (const alert of previous) {
    if (!covered.get(alert.kind)?.has(alert.sessionId) && !next.has(alert.id)) next.set(alert.id, alert);
  }
  return [...next.values()];
}

export function boundedAdd(set, value, limit = 200) {
  set.delete(value);
  set.add(value);
  if (set.size > limit) set.delete(set.values().next().value);
}

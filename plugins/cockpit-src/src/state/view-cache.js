import { mergeTaskRecords } from "../model/stall-policy.js";
import { mergeTaskInstanceRecord, taskRunIdOf, taskSlot, taskStartedAtOf } from "../model/task-failure.js";

export function createTaskEventQueue(onAccepted) {
  let sequence = 0;
  const lists = new Map();
  const entries = new Map();
  const retired = new Map();
  function isRetired(id, incoming, current) {
    const run = taskRunIdOf(incoming);
    if (!run) return false;
    const retiredAt = retired.get(JSON.stringify([id, run]));
    const currentStart = taskRunIdOf(current) === run ? 0 : taskStartedAtOf(current);
    return retiredAt !== undefined && taskStartedAtOf(incoming) <= Math.max(retiredAt, currentStart);
  }
  function merge(id, previous, incoming, authoritative = false) {
    const run = taskRunIdOf(incoming);
    const prior = taskRunIdOf(previous);
    const key = JSON.stringify([id, run]);
    if (isRetired(id, incoming, previous)) return previous;
    const record = mergeTaskInstanceRecord(previous, incoming, mergeTaskRecords, Date.now(), authoritative);
    if (prior && run && run !== prior && record !== previous) {
      retired.set(JSON.stringify([id, prior]), taskStartedAtOf(previous));
      if (retired.size > 320) retired.delete(retired.keys().next().value);
    }
    if (run && taskRunIdOf(record) === run) retired.delete(key);
    return record;
  }
  return {
    map: entries,
    snapshot: () => sequence,
    put(raw, { replace = false, agent = "" } = {}) {
      if (replace) {
        for (const [id, { record }] of entries) {
          if (!agent || (record.agentId || "main") === agent) entries.delete(id);
        }
        lists.set(agent, ++sequence);
        if (lists.size > 100) lists.delete(lists.keys().next().value);
      }
      for (const item of raw) {
        const incoming = agent ? { agentId: agent, ...item } : item;
        const id = taskSlot(incoming);
        if (!id) continue;
        const previous = entries.get(id)?.record;
        const record = merge(id, previous, incoming, replace);
        if (!record || record === previous) continue;
        entries.delete(id);
        entries.set(id, { sequence: ++sequence, record });
        // Observe accepted intermediate events before the next event replaces
        // this slot. A short running cycle may never make it into a render.
        onAccepted?.(record);
        if (entries.size > 160) entries.delete(entries.keys().next().value);
      }
    },
    visible: () => new Map([...entries].map(([id, { record }]) => [id, record])),
    reconcileMembership(records, since) {
      return records.filter(task => !(lists.get("") > since) && !(lists.get(task.agent_id || task.agentId || "main") > since));
    },
    mergeSnapshot(records, captured, requestStartedAt, viewTasks = []) {
      const byId = new Map();
      const view = new Map(viewTasks.map(task => [taskSlot(task), task]));
      for (const raw of this.reconcileMembership(records, requestStartedAt)) {
        const id = taskSlot(raw);
        if (!id) continue;
        // The retirement table outlives the one-shot event queue. Repeated
        // replies must not revive a retired run after its event was consumed.
        const supported = entries.get(id)?.record || view.get(id);
        if (isRetired(id, raw, supported)) {
          if (supported && !isRetired(id, supported)) byId.set(id, supported);
        } else {
          byId.set(id, raw);
        }
      }
      for (const [id, event] of entries) {
        if (event.sequence > captured) continue;
        if (event.sequence > requestStartedAt) {
          const record = merge(id, byId.get(id), event.record);
          if (record) byId.set(id, record);
        } else if (byId.has(id)) byId.set(id, merge(id, event.record, byId.get(id), true));
        entries.delete(id);
      }
      for (const [agent, seq] of lists) if (seq <= captured) lists.delete(agent);
      return [...byId.values()];
    },
  };
}

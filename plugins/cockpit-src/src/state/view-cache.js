import { mergeTaskRecords, taskIdentity } from "../model/stall-policy.js";

export function createTaskEventQueue() {
  let sequence = 0;
  const lists = new Map();
  const entries = new Map();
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
        const id = taskIdentity(item);
        if (!id) continue;
        const record = mergeTaskRecords(entries.get(id)?.record, agent ? { agentId: agent, ...item } : item);
        entries.delete(id);
        entries.set(id, { sequence: ++sequence, record });
        if (entries.size > 160) entries.delete(entries.keys().next().value);
      }
    },
    visible: () => new Map([...entries].map(([id, { record }]) => [id, record])),
    reconcileMembership(records, since) {
      return records.filter(task => !(lists.get("") > since) && !(lists.get(task.agent_id || task.agentId || "main") > since));
    },
    mergeSnapshot(records, captured, requestStartedAt) {
      const byId = new Map(this.reconcileMembership(records, requestStartedAt).filter(task => taskIdentity(task)).map(task => [taskIdentity(task), task]));
      for (const [id, event] of entries) {
        if (event.sequence > captured) continue;
        if (event.sequence > requestStartedAt) byId.set(id, mergeTaskRecords(byId.get(id), event.record));
        else if (byId.has(id)) byId.set(id, mergeTaskRecords(event.record, byId.get(id)));
        entries.delete(id);
      }
      for (const [agent, seq] of lists) if (seq <= captured) lists.delete(agent);
      return [...byId.values()];
    },
  };
}

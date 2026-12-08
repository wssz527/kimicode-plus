import { mergeTaskRecords, taskActivityObservation, taskIdentity } from "../model/stall-policy.js";

export const OBSERVATION_LIMIT = 800;

export function storeTaskObservation(observations, sessionId, task, evaluation) {
  const key = JSON.stringify([sessionId, task.taskId]);
  observations.delete(key);
  observations.set(key, evaluation.observation);
  if (observations.size > OBSERVATION_LIMIT) observations.delete(observations.keys().next().value);
}

export function createTaskJournal() {
  const sessions = new Map();
  let revision = 0;
  function get(id) {
    if (sessions.has(id)) return sessions.get(id);
    const entry = { tasks: new Map(), changes: new Map(), coverage: "limited", listRevisions: new Map() };
    sessions.set(id, entry);
    if (sessions.size > 100) sessions.delete(sessions.keys().next().value);
    return entry;
  }
  const agentOf = task => task?.agentId || task?.agent_id || "main";
  function replaceFromPoll(entry, tasks, since) {
    const next = new Map();
    const hasNewerList = agent => (entry.listRevisions.get("") || 0) > since || (entry.listRevisions.get(agent) || 0) > since;
    for (const task of tasks) {
      if (hasNewerList(agentOf(task))) continue;
      const id = taskIdentity(task);
      if (id) next.set(id, mergeTaskRecords(entry.tasks.get(id), task));
    }
    for (const [id, previous] of entry.tasks) {
      if (hasNewerList(agentOf(previous)) || (entry.changes.get(id) || 0) > since) next.set(id, previous);
      else entry.changes.delete(id);
    }
    for (const [agent, seq] of entry.listRevisions) if (seq <= since) entry.listRevisions.delete(agent);
    entry.tasks = next;
    trim(entry);
  }
  function trim(entry) {
    while (entry.tasks.size > 120) {
      const oldest = entry.tasks.keys().next().value;
      entry.tasks.delete(oldest);
      entry.changes.delete(oldest);
    }
  }
  return {
    sessions,
    revision: () => revision,
    commit(id, records, since, coverage) {
      const entry = get(id);
      if (coverage === "complete") {
        replaceFromPoll(entry, records.map(task => ({ ...task, observationCoverage: "complete" })), since);
      } else {
        for (const record of records) {
          const taskId = taskIdentity(record);
          if (!entry.changes.has(taskId)) entry.tasks.set(taskId, mergeTaskRecords(entry.tasks.get(taskId), { ...record, observationCoverage: "limited" }));
        }
        trim(entry);
      }
      entry.coverage = coverage;
      return entry;
    },
    apply(id, event) {
      const type = event.type;
      const payload = event.payload || {};
      if (type === "task.list" && Array.isArray(payload.tasks)) {
        const entry = get(id);
        const agent = event.agent_id || event.agentId || "";
        const scoped = [...entry.tasks].filter(([, task]) => !agent || agentOf(task) === agent);
        const previous = new Map(scoped);
        for (const [taskId] of scoped) {
          entry.tasks.delete(taskId);
          entry.changes.delete(taskId);
        }
        for (const task of payload.tasks) {
          const taskId = taskIdentity(task);
          if (taskId) entry.tasks.set(taskId, mergeTaskRecords(previous.get(taskId), { ...(agent ? { agentId: agent } : {}), ...task, observationCoverage: "complete" }));
        }
        if (!agent) entry.coverage = "complete";
        entry.listRevisions.set(agent, ++revision);
        if (entry.listRevisions.size > 100) entry.listRevisions.delete(entry.listRevisions.keys().next().value);
        trim(entry);
        return true;
      }
      const previous = sessions.get(id);
      const patch = type === "task.updated" || type === "task.ended" ? payload
        : previous && taskActivityObservation(event, [...previous.tasks.values()]);
      const taskId = taskIdentity(patch);
      if (!taskId) return false;
      const entry = get(id);
      const before = entry.tasks.get(taskId);
      const owner = event.agent_id || event.agentId;
      const taskEvent = type === "task.updated" || type === "task.ended";
      const next = mergeTaskRecords(before, owner && taskEvent ? { agentId: owner, ...patch } : patch);
      const eventRecord = mergeTaskRecords(null, patch);
      if (["lastActivityAt", "lastOutputAt", "updatedAt", "stepCount", "progressAtMs"].some(key => eventRecord[key] != null)) next.observationCoverage = "complete";
      if (type === "task.ended" && !patch.status && !patch.state) next.status = "ended";
      entry.tasks.delete(taskId);
      entry.tasks.set(taskId, next);
      entry.changes.set(taskId, ++revision);
      trim(entry);
      return true;
    },
  };
}

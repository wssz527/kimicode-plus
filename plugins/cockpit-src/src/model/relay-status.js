export const COMMAND_RECEIVE_RELAY_SNAPSHOT = "kimicode-plus.cockpit.receiveRelaySnapshot";
export const COMMAND_RELAY_SNAPSHOT = "kimicode-plus.relay.statusSnapshot";
export const COMMAND_RELAY_OPEN = "kimicode-plus.relay.open";

const ACTIVE_STATUSES = new Set(["running", "waiting_gate", "awaiting_interaction", "failed"]);

function trim(value, limit) {
  return typeof value === "string" ? Array.from(value.trim()).slice(0, limit).join("") : "";
}

export function formatRelayBadge(run) {
  if (!run) return "";
  const idx = Math.max(0, Number(run.stageIndex) || 0) + 1;
  const total = Math.max(idx, Number(run.stageCount) || 1);
  const name = trim(run.stageName, 28);
  return name ? `接力 ${idx}/${total} · ${name}` : `接力 ${idx}/${total}`;
}

export function normalizeRelaySnapshot(raw, nowMs = Date.now()) {
  if (!raw || typeof raw !== "object") return null;
  if (raw.source !== "kimicode-plus.relay" || raw.version !== 1) return null;
  const updatedAt = Number.isFinite(Number(raw.updatedAt)) && Number(raw.updatedAt) > 0
    ? Math.round(Number(raw.updatedAt))
    : Math.round(nowMs);
  if (raw.run === null || raw.run === undefined) {
    return { updatedAt, run: null };
  }
  const run = raw.run;
  if (typeof run !== "object") return null;
  const status = trim(run.status, 32);
  if (!ACTIVE_STATUSES.has(status)) {
    return { updatedAt, run: null };
  }
  const stageCount = Math.max(1, Math.min(20, Math.round(Number(run.stageCount) || 1)));
  const stageIndex = Math.max(0, Math.min(stageCount - 1, Math.round(Number(run.stageIndex) || 0)));
  const startedAtMs = Number.isFinite(Number(run.startedAtMs)) && Number(run.startedAtMs) > 0
    ? Math.round(Number(run.startedAtMs))
    : updatedAt;

  return {
    updatedAt,
    run: {
      id: trim(run.id, 120) || "active-relay",
      goal: trim(run.goal, 120),
      templateName: trim(run.templateName, 60),
      status,
      stageIndex,
      stageCount,
      stageName: trim(run.stageName, 60) || `阶段 ${stageIndex + 1}`,
      sessionId: trim(run.sessionId, 160),
      model: trim(run.model, 80),
      startedAtMs,
      summary: trim(run.summary, 240) || "任务接力正在推进中",
    },
  };
}

export function mergeRelayStatus(buckets, relayRun, nowMs = Date.now(), { blockedSessionIds = null } = {}) {
  const approvals = Array.isArray(buckets?.approvals) ? buckets.approvals : [];
  const stalledOrError = Array.isArray(buckets?.stalledOrError) ? buckets.stalledOrError : [];
  const suspected = Array.isArray(buckets?.suspected) ? buckets.suspected : [];
  const running = Array.isArray(buckets?.running) ? buckets.running : [];
  if (!relayRun || !ACTIVE_STATUSES.has(relayRun.status)) {
    return { approvals, stalledOrError, suspected, running };
  }

  const relayTag = formatRelayBadge(relayRun);
  const tagIfMatch = list => list.map(item => (
    relayRun.sessionId && item?.sessionId === relayRun.sessionId
      ? { ...item, relayTag }
      : item
  ));

  const nextApprovals = tagIfMatch(approvals);
  const nextStalled = tagIfMatch(stalledOrError);
  const nextSuspected = tagIfMatch(suspected);
  const nextRunning = tagIfMatch(running);
  const title = relayRun.goal || relayRun.templateName || "任务接力";
  const sinceMs = relayRun.startedAtMs || nowMs;
  const elapsedMs = Math.max(0, nowMs - sinceMs);

  if (relayRun.status === "waiting_gate") {
    nextApprovals.unshift({
      key: `relay:gate:${relayRun.id}:${relayRun.stageIndex}`,
      source: "relay",
      kind: "relay_gate",
      canDirectApprove: false,
      interactionId: "",
      sessionId: relayRun.sessionId,
      sessionTitle: title,
      cwd: "",
      cwdShort: "",
      model: relayRun.model,
      toolName: relayTag,
      summary: relayRun.summary,
      waitingSinceMs: sinceMs,
      waitingMs: elapsedMs,
      relayTag,
      relayRun,
    });
  } else if (relayRun.status === "failed") {
    const alreadyInStalled = Boolean(relayRun.sessionId)
      && nextStalled.some(item => item.sessionId === relayRun.sessionId);
    if (!alreadyInStalled) {
      nextStalled.unshift({
        key: `relay:failed:${relayRun.id}:${relayRun.stageIndex}`,
        source: "relay",
        level: "confirmed_anomaly",
        kind: "RELAY_FAILED",
        badgeLabel: `接力异常 ${relayRun.stageIndex + 1}/${relayRun.stageCount}`,
        sessionId: relayRun.sessionId,
        sessionTitle: title,
        cwd: "",
        cwdShort: "",
        reason: relayRun.summary,
        sinceMs,
        durationMs: elapsedMs,
        canAbortSession: false,
        stalledTasks: [],
        relayTag,
        relayRun,
      });
    }
  } else {
    const coveredByExisting = Boolean(relayRun.sessionId) && (
      blockedSessionIds?.has(relayRun.sessionId)
      || nextApprovals.some(item => item.sessionId === relayRun.sessionId)
      || nextStalled.some(item => item.sessionId === relayRun.sessionId)
      || nextSuspected.some(item => item.sessionId === relayRun.sessionId)
      || nextRunning.some(item => item.sessionId === relayRun.sessionId)
    );
    if (!coveredByExisting) {
      nextRunning.unshift({
        key: `relay:run:${relayRun.id}:${relayRun.stageIndex}`,
        source: "relay",
        sessionId: relayRun.sessionId,
        sessionTitle: title,
        cwd: "",
        cwdShort: "",
        model: relayRun.model,
        activeTool: "",
        isBackground: false,
        activeTaskCount: 0,
        activeTasks: [],
        startedAtMs: sinceMs,
        elapsedMs,
        usage: null,
        relayTag,
        relaySummary: relayRun.summary,
        relayRun,
      });
    }
  }

  return {
    approvals: nextApprovals,
    stalledOrError: nextStalled,
    suspected: nextSuspected,
    running: nextRunning,
  };
}

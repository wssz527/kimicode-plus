import { passGuardStorageKey } from './guard-store.js';

export async function requestApprove(ctx, sessionId, interactionId, pass = null, extractedInfo = null) {
  const payload = {
    id: sessionId,
    interactionId,
    value: { decision: "approved" },
  };
  const passExpiresAt = Number(pass?.expiresAt);
  if (Number.isFinite(passExpiresAt) && passExpiresAt > 0) {
    payload.expiresAt = passExpiresAt;
  }
  if (pass) {
    const info = Array.isArray(extractedInfo)
      ? { paths: extractedInfo, workingDir: "", truncated: false }
      : (extractedInfo && typeof extractedInfo === "object" ? extractedInfo : { paths: [], workingDir: "", truncated: false });
    payload.passGuard = {
      passId: pass.passId || "",
      storageKey: passGuardStorageKey(sessionId),
      allowedRoot: pass.cwd || "",
      workingDir: typeof info.workingDir === "string" && info.workingDir.trim() ? info.workingDir : "",
      truncated: Boolean(info.truncated),
      paths: (Array.isArray(info.paths) ? info.paths : [])
        .filter(p => typeof p === "string" && p.length > 0),
    };
  }
  if (typeof ctx?.core?.request === "function") {
    return ctx.core.request("sessions.approve", payload);
  }
  if (typeof ctx?.sessions?.approve === "function") {
    return ctx.sessions.approve(payload);
  }
  throw new Error("当前宿主未提供 sessions.approve 能力");
}

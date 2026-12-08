import { utf8ByteLength } from '../model/text.js';

async function revocationKey(passId) {
  const key = `pass.revoked:${encodeURIComponent(passId)}`;
  if (utf8ByteLength(key) <= 200) return key;
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(passId));
  return `pass.revoked:sha256:${Array.from(new Uint8Array(bytes), value => value.toString(16).padStart(2, "0")).join("")}`;
}

export async function readSharedRevocation(storage, pass) {
  const raw = await storage.get(await revocationKey(pass.passId));
  if (raw === undefined) return null;
  if (raw?.passId !== pass.passId || raw?.sessionId !== pass.sessionId || !Number.isFinite(Date.parse(raw.revokedAt))) {
    throw new Error("共享撤销记录无法识别");
  }
  return raw;
}

export async function persistSharedRevocation(storage, tombstone) {
  await storage.set(await revocationKey(tombstone.passId), { ...tombstone, status: "revoked", revoked: true });
}

export async function removeSharedRevocation(storage, pass) {
  if (typeof storage.delete === "function") await storage.delete(await revocationKey(pass.passId));
}

export async function probeGuardCAS(storage) {
  if (typeof storage?.compareAndSet !== "function" || typeof storage.get !== "function") return "unsupported";
  try {
    const result = await storage.compareAndSet("pass.casProbe", { probe: "never stored" }, null);
    return result?.swapped === false && typeof result.found === "boolean" ? "ready" : "unknown";
  } catch (error) {
    const code = error?.code || error?.data?.code;
    return code === "PLUGIN_ACTION_UNKNOWN" || Number(error?.status) === 404 ? "unsupported" : "unknown";
  }
}

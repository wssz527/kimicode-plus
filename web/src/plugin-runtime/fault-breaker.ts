export const DEFAULT_FAULT_WINDOW_MS = 60_000;
export const DEFAULT_FAULT_LIMIT = 5;

export const PASSIVE_REFUSAL_CODES: ReadonlySet<string> = new Set([
  "PLUGIN_IDENTITY_REJECTED",
  "PLUGIN_DISABLED",
  "MANAGER_CLOSED",
  "SAFE_MODE",
  "PLUGIN_NOT_FOUND",
  "PLUGIN_REVISION_MISMATCH",
  "PLUGIN_STARTUP_UNAVAILABLE",
]);

export interface FaultDecision {
  ignored: boolean;
  tripped: boolean;
  fatal: boolean;
  count: number;
  limit: number;
  code: string;
  message: string;
}

export interface FaultBreakerOptions {
  windowMs?: number;
  limit?: number;
  now?: () => number;
  passiveRefusals?: Iterable<string>;
  onFault?: (id: string, error: unknown, decision: FaultDecision) => void;
  onTrip?: (id: string, error: unknown, decision: FaultDecision) => void;
}

function extractErrorMeta(error: unknown, fallbackCode = "RENDERER_ERROR"): {
  code: string;
  status: number | undefined;
  message: string;
} {
  const candidate = error as { code?: unknown; status?: unknown; message?: unknown } | null | undefined;
  const code =
    candidate && typeof candidate === "object" && typeof candidate.code === "string" && candidate.code
      ? candidate.code
      : fallbackCode;
  const status =
    candidate && typeof candidate === "object" && typeof candidate.status === "number"
      ? candidate.status
      : undefined;
  const message =
    candidate && typeof candidate === "object" && typeof candidate.message === "string" && candidate.message
      ? candidate.message
      : String(error ?? fallbackCode);
  return { code, status, message };
}

export function isPassiveRefusal(
  error: unknown,
  extraCodes?: ReadonlySet<string>,
): boolean {
  const { code, status } = extractErrorMeta(error, "");
  if (status === 401) return true;
  if (code && PASSIVE_REFUSAL_CODES.has(code)) return true;
  if (code && extraCodes?.has(code)) return true;
  return false;
}

export class PluginFaultBreaker {
  readonly windowMs: number;
  readonly limit: number;
  private readonly now: () => number;
  private readonly extraPassive: ReadonlySet<string>;
  private readonly onFault?: (id: string, error: unknown, decision: FaultDecision) => void;
  private readonly onTrip?: (id: string, error: unknown, decision: FaultDecision) => void;
  private readonly history = new Map<string, number[]>();
  private readonly trippedIds = new Set<string>();

  constructor(options: FaultBreakerOptions = {}) {
    this.windowMs =
      typeof options.windowMs === "number" && Number.isFinite(options.windowMs) && options.windowMs > 0
        ? options.windowMs
        : DEFAULT_FAULT_WINDOW_MS;
    this.limit =
      typeof options.limit === "number" && Number.isFinite(options.limit) && options.limit >= 1
        ? Math.floor(options.limit)
        : DEFAULT_FAULT_LIMIT;
    this.now = options.now ?? (() => Date.now());
    this.extraPassive = options.passiveRefusals ? new Set(options.passiveRefusals) : new Set();
    this.onFault = options.onFault;
    this.onTrip = options.onTrip;
  }

  private prune(id: string, at: number): number[] {
    const entries = this.history.get(id);
    if (!entries || entries.length === 0) return [];
    const cutoff = at - this.windowMs;
    const kept = entries.filter(timestamp => timestamp > cutoff);
    if (kept.length === 0) {
      this.history.delete(id);
    } else {
      this.history.set(id, kept);
    }
    return kept;
  }

  isPassive(error: unknown): boolean {
    return isPassiveRefusal(error, this.extraPassive);
  }

  count(id: string): number {
    return this.prune(id, this.now()).length;
  }

  isTripped(id: string): boolean {
    return this.trippedIds.has(id);
  }

  record(id: string, error: unknown): FaultDecision {
    const { code, message } = extractErrorMeta(error);
    if (this.isPassive(error)) {
      return {
        ignored: true,
        tripped: false,
        fatal: false,
        count: this.count(id),
        limit: this.limit,
        code,
        message,
      };
    }

    const at = this.now();
    const kept = this.prune(id, at);
    kept.push(at);

    if (kept.length >= this.limit) {
      this.history.delete(id);
      this.trippedIds.add(id);
      const decision: FaultDecision = {
        ignored: false,
        tripped: true,
        fatal: true,
        count: kept.length,
        limit: this.limit,
        code,
        message,
      };
      this.onFault?.(id, error, decision);
      this.onTrip?.(id, error, decision);
      return decision;
    }

    this.history.set(id, kept);
    const decision: FaultDecision = {
      ignored: false,
      tripped: false,
      fatal: false,
      count: kept.length,
      limit: this.limit,
      code,
      message,
    };
    this.onFault?.(id, error, decision);
    return decision;
  }

  recordActivationFailure(id: string, error: unknown): FaultDecision {
    const { code, message } = extractErrorMeta(error, "PLUGIN_ACTIVATION_FAILED");
    if (this.isPassive(error)) {
      return {
        ignored: true,
        tripped: false,
        fatal: false,
        count: this.count(id),
        limit: this.limit,
        code,
        message,
      };
    }
    this.history.delete(id);
    this.trippedIds.add(id);
    const decision: FaultDecision = {
      ignored: false,
      tripped: true,
      fatal: true,
      count: 1,
      limit: this.limit,
      code,
      message,
    };
    this.onFault?.(id, error, decision);
    this.onTrip?.(id, error, decision);
    return decision;
  }

  reset(id: string): void {
    this.history.delete(id);
    this.trippedIds.delete(id);
  }

  clear(): void {
    this.history.clear();
    this.trippedIds.clear();
  }
}

export function createFaultBreaker(options?: FaultBreakerOptions): PluginFaultBreaker {
  return new PluginFaultBreaker(options);
}

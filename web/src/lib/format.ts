const dateTimeFormatter = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number") {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  if (/^\d{10,13}$/.test(text)) {
    const numeric = Number(text);
    const date = new Date(text.length === 10 ? numeric * 1000 : numeric);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function fmtDateTime(value: unknown): string {
  const date = toDate(value);
  return date ? dateTimeFormatter.format(date).replace(/\//g, "-") : "UNKNOWN";
}

export function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "UNKNOWN";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const STATE_LABELS: Record<string, string> = {
  OK: "正常",
  READY: "就绪",
  DELIVERED: "已送达",
  COMPLETE: "已完成",
  AVAILABLE: "可用",
  ENABLED: "已启用",
  ENABLE: "启用",
  SUCCESS: "成功",
  DISABLED: "已停用",
  BLOCKED: "需显式启用",
  ENABLING: "启用中",
  UNAVAILABLE: "不可用",
  CHANGED: "已变化",
  UNVERIFIED: "未验证",
  UNKNOWN: "未知",
  TIMEOUT: "超时未确认",
  OCCUPIED: "占用未确认",
  EMPTY: "空回执",
  PANIC: "模拟崩溃",
  FAILED: "失败",
  FAULTED: "故障",
  REJECTED: "已拒绝",
  FAULT: "故障",
  ERROR: "错误",
  INFLIGHT: "提交中",
  PENDING: "待提交",
  PAIRING: "配对中",
  STREAMING: "生成中",
  PARTIAL: "部分数据",
  MOCK: "Mock",
  ACTIVE: "活动中",
  DISABLE: "停用",
};

export function stateLabel(state: string | null | undefined): string {
  if (!state) return "UNKNOWN";
  return STATE_LABELS[state.toUpperCase()] ?? state;
}

export function stateTone(state: string | null | undefined): "neutral" | "success" | "warn" | "danger" | "info" {
  switch ((state ?? "").toUpperCase()) {
    case "OK":
    case "READY":
    case "DELIVERED":
    case "COMPLETE":
    case "AVAILABLE":
    case "ENABLED":
    case "SUCCESS":
      return "success";
    case "UNKNOWN":
    case "TIMEOUT":
    case "OCCUPIED":
    case "EMPTY":
    case "CHANGED":
    case "UNVERIFIED":
    case "PARTIAL":
    case "PENDING":
      return "warn";
    case "FAILED":
    case "FAULTED":
    case "PANIC":
    case "ERROR":
    case "UNAVAILABLE":
      return "danger";
    case "INFLIGHT":
    case "STREAMING":
    case "PAIRING":
      return "info";
    default:
      return "neutral";
  }
}

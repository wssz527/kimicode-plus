import { computeLedgerStats } from "../model/export-format.js";
import { truncateLine, utf8ByteLength } from "../model/format.js";

export const SNAPSHOT_INDEX_KEY = "ledger.snapshots.v1.index";
export const SNAPSHOT_ITEM_PREFIX = "ledger.snapshots.v1.item.";
export const MAX_SNAPSHOTS = 20;
export const SNAPSHOT_ITEM_BYTE_BUDGET = 28 * 1024;
export function fitSnapshotToBudget(snapshot) {
  const inputCommands = Array.isArray(snapshot.commands) ? snapshot.commands : [];
  const inputClaims = Array.isArray(snapshot.claims) ? snapshot.claims : [];
  const markdown = String(snapshot.markdown || "");
  const commands = inputCommands.map(cmd => ({
    id: truncateLine(cmd.id, 120),
    command: truncateLine(cmd.command, 260),
    category: cmd.category,
    isVerification: cmd.isVerification,
    verdict: cmd.verdict,
    exitCode: cmd.exitCode,
    exitReason: truncateLine(cmd.exitReason, 160),
    durationMs: cmd.durationMs,
    at: cmd.at,
  }));
  const claims = inputClaims.map(claim => ({
    id: truncateLine(claim.id, 120),
    status: claim.status,
    text: truncateLine(claim.text, 220),
    reason: truncateLine(claim.reason, 220),
  }));
  const originalCount = { commands: commands.length, claims: claims.length };
  const base = {
    id: truncateLine(snapshot.id, 120),
    sessionId: truncateLine(snapshot.sessionId, 140),
    sessionTitle: truncateLine(snapshot.sessionTitle, 200),
    cwd: truncateLine(snapshot.cwd, 300),
    savedAt: snapshot.savedAt,
    hasMoreHistory: Boolean(snapshot.hasMoreHistory),
    totalCommands: snapshot.totalCommands ?? commands.length,
    originalCount,
  };
  const fit = (commandCount, claimCount, body = markdown, markdownTruncated = false) => {
    const retainedCommands = commandCount ? commands.slice(-commandCount) : [];
    const retainedClaims = claimCount ? claims.slice(-claimCount) : [];
    const retainedCount = { commands: retainedCommands.length, claims: retainedClaims.length };
    const detailClipped = retainedCommands.some((cmd, i) => cmd.command.endsWith("…") && cmd.command !== inputCommands[inputCommands.length - commandCount + i]?.command)
      || retainedClaims.some((claim, i) => claim.text.endsWith("…") && claim.text !== inputClaims[inputClaims.length - claimCount + i]?.text || claim.reason.endsWith("…") && claim.reason !== inputClaims[inputClaims.length - claimCount + i]?.reason);
    const truncated = markdownTruncated || detailClipped || commandCount !== commands.length || claimCount !== claims.length;
    const mode = !commandCount && !claimCount && truncated ? "markdown_only" : "details";
    const notice = truncated ? `\n\n> 快照存档保留 ${commandCount} / ${commands.length} 条命令明细、${claimCount} / ${claims.length} 条声明明细。${markdownTruncated ? "正文尾部已裁剪。" : ""}\n` : "";
    return {
      ...base,
      selectedCount: commandCount,
      retainedCount,
      truncated,
      markdownTruncated,
      mode,
      stats: computeLedgerStats(retainedCommands, retainedClaims),
      markdown: body + notice,
      commands: retainedCommands,
      claims: retainedClaims,
    };
  };
  const fits = value => utf8ByteLength(JSON.stringify(value)) < SNAPSHOT_ITEM_BYTE_BUDGET;
  const all = fit(commands.length, claims.length);
  if (fits(all)) return all;
  const markdownOnly = fit(0, 0);
  if (fits(markdownOnly)) {
    let best = markdownOnly;
    let lower = 1;
    let upper = Math.max(commands.length, claims.length);
    while (lower <= upper) {
      const count = (lower + upper) >>> 1;
      const candidate = fit(Math.min(commands.length, count), Math.min(claims.length, count));
      if (fits(candidate)) {
        best = candidate;
        lower = count + 1;
      } else upper = count - 1;
    }
    return best;
  }
  const chars = Array.from(markdown);
  let best = fit(0, 0, "", true);
  let lower = 1;
  let upper = Math.min(chars.length, SNAPSHOT_ITEM_BYTE_BUDGET);
  while (lower <= upper) {
    const count = (lower + upper) >>> 1;
    const candidate = fit(0, 0, chars.slice(0, count).join(""), true);
    if (fits(candidate)) {
      best = candidate;
      lower = count + 1;
    } else upper = count - 1;
  }
  return best;
}

export function snapshotCountLabel(snapshot) {
  const kept = snapshot.retainedCount || (Array.isArray(snapshot.commands) && Array.isArray(snapshot.claims)
    ? { commands: snapshot.commands.length, claims: snapshot.claims.length } : null);
  if (!kept) return "早期快照 · 打开详情查看留存数量";
  const original = snapshot.originalCount || {
    commands: snapshot.selectedCount ?? kept.commands,
    claims: snapshot.stats?.totalClaims ?? kept.claims,
  };
  const counts = `已存档 ${kept.commands} / 原共 ${original.commands} 条命令，${kept.claims} / 原共 ${original.claims} 条声明`;
  if (snapshot.mode === "markdown_only" || !kept.commands && !kept.claims && (original.commands || original.claims)) return `${counts} · 仅保留报告正文`;
  return snapshot.truncated || kept.commands < original.commands || kept.claims < original.claims ? `${counts} · 已裁剪` : counts;
}

export function createSnapshotService(storage) {
  let pending = Promise.resolve();
  const load = async () => {
    const index = await storage.get(SNAPSHOT_INDEX_KEY);
    return Array.isArray(index) ? index.slice(0, MAX_SNAPSHOTS) : [];
  };
  function enqueue(run) {
    const result = pending.then(run);
    pending = result.catch(() => {});
    return result;
  }
  async function writeIndex(update) {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const previous = await storage.get(SNAPSHOT_INDEX_KEY);
      const items = Array.isArray(previous) ? previous : [];
      const next = update(items).slice(0, MAX_SNAPSHOTS);
      while (utf8ByteLength(JSON.stringify(next)) >= SNAPSHOT_ITEM_BYTE_BUDGET && next.length > 1) next.pop();
      if (typeof storage.compareAndSet === "function") {
        try {
          const result = await storage.compareAndSet(SNAPSHOT_INDEX_KEY, previous, next);
          if (!result.swapped) continue;
        } catch (error) {
          if (error?.code !== "PLUGIN_STORAGE_UNAVAILABLE") throw error;
          await storage.set(SNAPSHOT_INDEX_KEY, next);
        }
      } else await storage.set(SNAPSHOT_INDEX_KEY, next);
      const kept = new Set(next.map(item => item?.id));
      await Promise.all(items.filter(item => item?.id && !kept.has(item.id)).map(item => storage.delete(SNAPSHOT_ITEM_PREFIX + item.id).catch(() => {})));
      return next;
    }
    throw new Error("档案索引正在被其他窗口更新，请重试");
  }
  return {
    load,
    read: id => storage.get(SNAPSHOT_ITEM_PREFIX + id),
    save: snapshot => enqueue(async () => {
      const payload = fitSnapshotToBudget(snapshot);
      const { commands, claims, markdown, ...metadata } = payload;
      const key = SNAPSHOT_ITEM_PREFIX + payload.id;
      await storage.set(key, payload);
      try {
        return { index: await writeIndex(items => [metadata, ...items.filter(item => item?.id !== metadata.id)]), payload };
      } catch (error) {
        await storage.delete(key).catch(() => {});
        throw error;
      }
    }),
    remove: id => enqueue(() => writeIndex(items => items.filter(item => item?.id !== id))),
  };
}

import { collectOrderedMessages, extractHistoryRecords } from "../services/history.js";
import { classifyCommand, prepareCommand } from "../model/command-classify.js";
import { extractAndVerifyClaims } from "../model/claims.js";
import { computeLedgerStats } from "../model/export-format.js";
import { normalizeCwd } from "../model/shell-parser.js";

export function mergeLedger({ view = null, historyPages = [] } = {}, previous = null) {
  const ordered = collectOrderedMessages(view, historyPages);
  const { commands, assistantMessages, editSeqs } = extractHistoryRecords(ordered);
  const session = view?.session || {};
  const cwd = String(session.cwd || session.workspace_root || session.workspaceRoot || "").trim();
  const repoRoot = normalizeCwd(cwd);
  const compatible = previous?.session.id === String(session.id || "") && previous?.session.cwd === cwd;
  const commandCache = new Map();
  let parsedCommands = 0;
  const prepared = commands.map(cmd => {
    const parseKey = JSON.stringify([cmd.command, cmd.cwd]);
    let parsed = commandCache.get(parseKey) || (compatible ? previous.commandCache?.get(parseKey) : null);
    if (!parsed) {
      parsed = classifyCommand(cmd.command, { cwd: cmd.cwd, repoRoot });
      parsedCommands += 1;
    }
    commandCache.set(parseKey, parsed);
    const evidenceKey = JSON.stringify([cmd.id, cmd.command, cmd.cwd, cmd.verdict, cmd.exitSource, cmd.exitCode, cmd.inferred, cmd.noTestsRan]);
    return prepareCommand({ ...cmd, evidenceKey }, repoRoot, parsed);
  });
  const resolved = extractAndVerifyClaims(assistantMessages, prepared, editSeqs, repoRoot, compatible ? previous.claimCache : undefined);
  const claims = [...resolved];
  const ledger = {
    session: {
      id: String(session.id || ""),
      title: String(session.title || "").trim() || String(session.id || "未命名会话"),
      cwd,
      model: String(session.model || session.agent_config?.model || "").trim(),
      status: String(session.status || "").trim(),
      updatedAt: session.updated_at || session.updatedAt || "",
    },
    messageCount: ordered.messages.length,
    commands: prepared,
    claims,
    stats: computeLedgerStats(prepared, claims),
  };
  Object.defineProperties(ledger, {
    editSeqs: { value: editSeqs },
    commandCache: { value: commandCache },
    claimCache: { value: resolved.cache },
    work: { value: { parsedCommands, recomputedClaims: resolved.recomputed } },
  });
  return ledger;
}

export function extractLedgerData(input) {
  return mergeLedger(input);
}

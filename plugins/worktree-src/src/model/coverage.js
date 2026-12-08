export const PATH_IDENTITY_LIMIT = "覆盖受限（无法解析符号链接）";

export function isCoverageLimited(snapshot) {
  const stats = snapshot?.stats || {};
  return Boolean(snapshot?.conflictsError || snapshot?.coreError || snapshot?.pathErrors?.length
    || stats.invalidPathCount || stats.truncatedSessionScan || stats.truncatedConflictScan || stats.truncatedWorktreeScan
    || snapshot?.repos?.some(repo => repo.worktrees.some(tree => tree.truncated === true || tree.statusError)));
}

export function coverageSummary(stats) {
  const eligible = stats.eligibleSessionCount ?? 0;
  const submitted = stats.attemptedSessionCount ?? 0;
  const parts = [`${stats.repoCount || 0} 个仓库`, `已提交 ${submitted}/${eligible} 个可检查会话`];
  if (stats.archivedSkippedCount) parts.push(`排除 ${stats.archivedSkippedCount} 个归档会话`);
  if (stats.noDirectoryCount) parts.push(`${stats.noDirectoryCount} 个无目录`);
  if (stats.userSkippedCount) parts.push(`${stats.userSkippedCount} 个按设置跳过`);
  if (stats.invalidPathCount) parts.push(`${stats.invalidPathCount} 个目录无效`);
  if (stats.truncatedConflictScan) parts.push("宿主仅返回部分检查结果");
  if (stats.nonGitSessionCount) parts.push(`${stats.nonGitSessionCount} 个位于非 Git 目录`);
  return parts.join(" · ");
}

export function foldedDirectoryCount(files) {
  return files.filter(file => file.endsWith("/")).length;
}

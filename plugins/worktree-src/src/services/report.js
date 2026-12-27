import { formatWorktreeBranch } from "../model/aggregate.js";
import { hasPathIdentityNotice, isCoverageLimited, PATH_IDENTITY_LIMIT, coverageSummary, foldedDirectoryCount } from "../model/coverage.js";
import { sessionDisplayTitle } from "./sessions.js";

export function shortHead(head) {
  const clean = String(head || "").trim();
  if (!clean) return "";
  return clean.slice(0, 7);
}

export function formatClockTime(ts) {
  if (!ts) return "--:--:--";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "--:--:--";
  const pad = n => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatIsoLocal(ts) {
  const d = new Date(ts || Date.now());
  if (Number.isNaN(d.getTime())) return "";
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
export function buildMarkdownReport(snapshot) {
  const lines = [];
  const stats = snapshot.stats || {};
  const fileConflicts = snapshot.fileConflicts || [];
  const sharedWorktrees = snapshot.sharedWorktrees || [];
  const repos = snapshot.repos || [];
  const pathErrors = snapshot.pathErrors || [];
  const coverageLimited = isCoverageLimited(snapshot);

  const statusText = fileConflicts.length > 0
    ? `高危：发现 ${fileConflicts.length} 处跨会话同文件冲突`
    : (sharedWorktrees.length > 0
      ? `提醒：发现 ${sharedWorktrees.length} 个多会话共用 Worktree`
      : (coverageLimited
        ? "受限：部分巡检失败或改动数超限，无法确认无冲突"
        : "安全：当前跨会话工作树无文件重叠冲突"));

  lines.push("# Git Worktree 管家与跨会话冲突只读检查报告");
  lines.push("");
  if (coverageLimited) {
    lines.push("> **检查受限（部分失败或改动数超限，无法确认无冲突）**：本次巡检存在失败或截断的检查项，");
    lines.push("> 文件冲突雷达覆盖不完整，即便下方显示「安全」字样也不能视为完整结论，请人工复核后参考。");
    lines.push("");
  }
  lines.push(`- 巡检时间：${formatIsoLocal(snapshot.lastRefreshedAt || Date.now())}`);
  lines.push(`- 总体状态：${statusText}`);
  lines.push(`- 检查范围：${coverageSummary(stats)}`);
  if (hasPathIdentityNotice(snapshot)) lines.push(`- ${PATH_IDENTITY_LIMIT}`);
  lines.push(`- 巡检模式：严格只读（零 Git 写操作）`);
  lines.push("");

  lines.push("## 1. 概览统计");
  lines.push("");
  lines.push("| 指标 | 数值 |");
  lines.push("| --- | ---: |");
  lines.push(`| 已纳管 Git 仓库 | ${stats.repoCount || 0} |`);
  lines.push(`| Worktree 总数 | ${stats.worktreeCount || 0} |`);
  lines.push(`| 含未提交改动 Worktree | ${stats.dirtyWorktreeCount || 0} |`);
  lines.push(`| 关联 Git 活跃会话 | ${stats.gitSessionCount || 0} |`);
  if (Number(stats.invalidPathCount) > 0) {
    lines.push(`| 工作目录无效（无法读取） | ${stats.invalidPathCount} |`);
  }
  lines.push(`| 跨会话同文件冲突（高危） | ${stats.fileConflictCount || 0} |`);
  lines.push(`| 多会话共用 Worktree（提醒） | ${stats.sharedWorktreeCount || 0} |`);
  lines.push("");

  lines.push("## 2. 跨会话冲突预警雷达");
  lines.push("");
  if (coverageLimited) {
    lines.push("**检查受限（部分失败或改动数超限，无法确认无冲突）**：以下雷达结论基于不完整的巡检结果；");
    if (Number(stats.invalidPathCount) > 0) {
      lines.push(`本次有 ${stats.invalidPathCount} 个会话因工作目录无效被跳过，未参与冲突比对；`);
    }
    lines.push("失败 / 跳过 / 截断的明细见「单路径巡检异常」与各 Worktree 条目，请人工复核。");
    lines.push("");
  }
  if (fileConflicts.length === 0 && sharedWorktrees.length === 0) {
    if (coverageLimited) {
      lines.push("基于已完成的巡检未发现文件重叠冲突，但存在未覆盖项，不能确认全部工作树无冲突。");
    } else {
      lines.push("当前跨会话工作树无文件重叠冲突，亦无多会话共用同一 Worktree 的情况。");
    }
    lines.push("");
  } else {
    if (fileConflicts.length > 0) {
      lines.push(`### 高危 · 跨会话同文件改动冲突（${fileConflicts.length} 处）`);
      lines.push("");
      fileConflicts.forEach((fc, idx) => {
        const safeFile = fc.file.replace(/`/g, "'");
        lines.push(`${idx + 1}. \`${safeFile}\`（仓库：${fc.repoName}）`);
        for (const wt of fc.worktrees) {
          const wtSess = wt.sessions.map(s => sessionDisplayTitle(s)).join("、") || "无关联会话";
          lines.push(`   - Worktree：\`${wt.path}\`（分支：${wt.branch} · 会话：${wtSess}）`);
        }
      });
      lines.push("");
    }
    if (sharedWorktrees.length > 0) {
      lines.push(`### 提醒 · 多会话共用同一 Worktree（${sharedWorktrees.length} 处）`);
      lines.push("");
      sharedWorktrees.forEach((sw, idx) => {
        const sessList = sw.sessions.map(s => `${sessionDisplayTitle(s)} (${s.id.slice(0, 8)})`).join("、");
        lines.push(`${idx + 1}. \`${sw.worktree}\`（仓库：${sw.repoName} · 分支：${sw.branch} · 脏文件：${sw.dirtyCount}）`);
        lines.push(`   - 共用会话：${sessList}`);
        lines.push("   - 建议：为并行任务创建独立 git worktree 隔离目录，避免互相覆盖工作区改动。");
      });
      lines.push("");
    }
  }

  lines.push("## 3. Git Worktree 全景清单");
  lines.push("");
  if (repos.length === 0) {
    lines.push("当前未发现可巡检的 Git 仓库。");
    lines.push("");
  } else {
    for (const repo of repos) {
      lines.push(`### 仓库：${repo.repoName}`);
      lines.push(`- 主路径：\`${repo.mainPath}\``);
      if (repo.repoCommonDir) {
        lines.push(`- Common Dir：\`${repo.repoCommonDir}\``);
      }
      lines.push(`- Worktree 数：${repo.worktrees.length} · 活跃会话数：${repo.activeSessionCount} · 脏文件合计：${repo.totalDirtyFiles}`);
      lines.push("");
      for (const wt of repo.worktrees) {
        const flags = [];
        if (wt.isMain) flags.push("主工作树");
        if (wt.detached) flags.push("detached HEAD");
        if (wt.bare) flags.push("bare");
        if (wt.locked) flags.push("locked");
        if (wt.prunable) flags.push("prunable");
        if (wt.missing) flags.push("missing");
        const flagStr = flags.length > 0 ? ` [${flags.join(", ")}]` : "";
        const headStr = wt.head ? ` @ ${shortHead(wt.head)}` : "";
        lines.push(`#### ${formatWorktreeBranch(wt)}${headStr}${flagStr}`);
        lines.push(`- 路径：\`${wt.path}\``);
        lines.push(wt.statusKnown ? `- 改动汇总：${wt.dirtyCount} 项（已暂存 ${wt.stagedCount ?? "未知"} / 未暂存 ${wt.unstagedCount ?? "未知"} / 未跟踪 ${wt.untrackedCount ?? "未知"}）` : "- 详情尚未读取");
        if (wt.sessions.length > 0) {
          lines.push(`- 活跃会话：${wt.sessions.map(s => `${sessionDisplayTitle(s)} (${s.id.slice(0, 8)})`).join("、")}`);
        }
        if (wt.statusError) lines.push(`- 读取改动失败：${wt.statusError}`);
        if (wt.truncated && !wt.modifiedFiles.length) lines.push("- 宿主截断了改动列表，本次没有返回条目。");
        const folded = foldedDirectoryCount(wt.modifiedFiles);
        if (folded) lines.push(`- ${folded} 个未跟踪目录按目录列出。`);
        if (wt.modifiedFiles.length > 0) {
          lines.push(`- 改动文件（${wt.modifiedFiles.length}${wt.truncated ? "，宿主已截断" : ""}）：`);
          for (const f of wt.modifiedFiles) {
            const isConf = wt.conflictMap && wt.conflictMap.has(f);
            lines.push(`  - ${isConf ? "[跨会话冲突] " : ""}\`${f.replace(/`/g, "'")}\``);
          }
        }
        lines.push("");
      }
    }
  }

  if (pathErrors.length > 0) {
    lines.push("## 4. 单路径巡检异常");
    lines.push("");
    for (const item of pathErrors) {
      lines.push(`- \`${item.path}\`：${item.message}${item.code ? ` (${item.code})` : ""}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

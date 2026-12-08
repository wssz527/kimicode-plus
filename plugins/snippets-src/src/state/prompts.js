import { cleanString, normalizeTags } from "../model/excerpt.js";

export const MAX_PROMPTS = 120;

const STARTER_PROMPTS = [
  {
    id: "starter-review",
    title: "严格代码审查清单",
    category: "审查",
    tags: ["review", "质量"],
    pinned: true,
    body: "请对 {{模块或变更范围}} 执行独立代码审查，按严重性（High / Medium）列出经确认的问题、文件行号、复现条件与最小修复方案；未发现实际问题时明确说明，不要为凑数编造结论。",
    updatedAt: 1700000005000,
    useCount: 0,
  },
  {
    id: "starter-rootcause",
    title: "根因排查与复现模板",
    category: "调试",
    tags: ["debug", "排错"],
    pinned: true,
    body: "当前在 {{模块名}} 观察到异常现象：{{异常现象}}。请先定位确切触发条件与根因，说明已证实事实与待验证假设，优先补一个可复现的最小测试后再修复。",
    updatedAt: 1700000004000,
    useCount: 0,
  },
  {
    id: "starter-pr-summary",
    title: "PR 变更与验证摘要",
    category: "交付",
    tags: ["pr", "总结"],
    pinned: false,
    body: "请基于当前工作区实际 diff 生成面向评审人的变更摘要：1) 核心改动与动机；2) 潜在回归面与风险点；3) 已实际执行的验证命令与结果（不要估算未运行的测试）。",
    updatedAt: 1700000003000,
    useCount: 0,
  },
  {
    id: "starter-refactor",
    title: "无行为变更重构评估",
    category: "架构",
    tags: ["refactor", "简化"],
    pinned: false,
    body: "请审视 {{目标文件或目录}} 的结构与职责边界，从复用、简化、性能与抽象层级四个维度找出真实可删减的重复与复杂度，给出不改变既定行为的最小收敛方案。",
    updatedAt: 1700000002000,
    useCount: 0,
  },
  {
    id: "starter-tests",
    title: "关键边界单测补全",
    category: "测试",
    tags: ["test", "边界"],
    pinned: false,
    body: "请针对 {{目标功能}} 梳理正常路径、并发竞态、错误恢复与权限边界，沿用项目现有测试框架补齐永久回归测试，并运行测试确认全绿。",
    updatedAt: 1700000001000,
    useCount: 0,
  },
];
export function extractTemplateVariables(body) {
  const text = String(body ?? "");
  const out = [];
  const seen = new Set();
  const re = /\{\{\s*([^{}\r\n]{1,48}?)\s*\}\}/g;
  let match;
  while ((match = re.exec(text)) !== null) {
    const name = match[1].trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

export function renderTemplate(body, values = {}) {
  const map = values && typeof values === "object" ? values : {};
  return String(body ?? "").replace(/\{\{\s*([^{}\r\n]{1,48}?)\s*\}\}/g, (full, rawName) => {
    const name = String(rawName || "").trim();
    if (!name) return full;
    const val = Object.hasOwn(map, name) ? map[name] : undefined;
    if (val === undefined || val === null || String(val).trim() === "") {
      return full;
    }
    return String(val);
  });
}

export function normalizeSnippetStore(raw) {
  if (raw === null || raw === undefined) {
    return {
      seeded: true,
      items: STARTER_PROMPTS.map(item => ({ ...item, tags: [...item.tags] })),
    };
  }
  const source = Array.isArray(raw.items) ? raw.items : [];
  const items = [];
  const seen = new Set();
  for (const item of source) {
    if (!item || typeof item !== "object") continue;
    const id = cleanString(item.id, 64) || `pr-${items.length + 1}`;
    if (seen.has(id)) continue;
    const title = cleanString(item.title, 80);
    const body = String(item.body ?? "").trim().slice(0, 8000);
    if (!title || !body) continue;
    seen.add(id);
    items.push({
      id,
      title,
      category: cleanString(item.category, 24) || "通用",
      tags: normalizeTags(item.tags),
      pinned: Boolean(item.pinned),
      body,
      updatedAt: Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : Date.now(),
      useCount: Math.max(0, Math.floor(Number(item.useCount) || 0)),
    });
    if (items.length >= MAX_PROMPTS) break;
  }
  return { seeded: true, items };
}


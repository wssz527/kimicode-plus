import type { ExtBridgeState, PluginList, PluginRecord, PluginUpdateItem, PluginUpdateStatus } from "../api.js";
import type { IconName } from "../components/iconNames.js";
import type { AddonFeatures } from "../native.js";

export type PluginCategoryKey = "core" | "workflow" | "automation" | "diagnostics" | "appearance";

export const MULTI_SESSION_FEATURE_ID = "kimicode-plus.multi-session";

export interface PluginCategorySpec {
  key: PluginCategoryKey;
  label: string;
  order: number;
}

export const PLUGIN_CATEGORIES: readonly PluginCategorySpec[] = [
  { key: "core", label: "核心配置与额度", order: 1 },
  { key: "workflow", label: "对话效率与协作", order: 2 },
  { key: "automation", label: "自动执行与盯盘", order: 3 },
  { key: "diagnostics", label: "排错与防踩坑", order: 4 },
  { key: "appearance", label: "界面与个性", order: 5 },
] as const;

const CATEGORY_SET = new Set<string>(PLUGIN_CATEGORIES.map(item => item.key));
const CATEGORY_ORDER: Record<string, number> = Object.fromEntries(
  PLUGIN_CATEGORIES.map(item => [item.key, item.order]),
);

export interface ExtensionMeta {
  id: string;
  category: PluginCategoryKey;
  displayName: string;
  shortDescription: string;
  entryHint: string;
  icon: IconName;
  order: number;
  builtinFeature?: "multiSession";
}

export const OFFICIAL_EXTENSION_LIST: readonly ExtensionMeta[] = [
  // 1. 核心配置与额度
  {
    id: "kimicode-plus.monitor",
    category: "core",
    displayName: "Monitor",
    shortDescription: "在左侧栏底部常驻显示 5 小时/每周额度、每日用量和外部余额。",
    entryHint: "左侧栏底部额度看板",
    icon: "usage",
    order: 10,
  },
  {
    id: "kimicode-plus.model-config",
    category: "core",
    displayName: "模型能力配置",
    shortDescription: "给各家模型设置识图、思考深度和字数上限，支持一键套用推荐值。",
    entryHint: "设置 → 模型供应商 / 通用",
    icon: "models",
    order: 20,
  },
  {
    id: "kimicode-plus.agent-config",
    category: "core",
    displayName: "子代理与权限",
    shortDescription: "设置子代理的模型顺序、运行步数上限，以及危险命令的拦截规则。",
    entryHint: "设置 → 智能体与会话",
    icon: "shield",
    order: 30,
  },
  {
    id: "kimicode-plus.accounts",
    category: "core",
    displayName: "多账号切换",
    shortDescription: "同时登录多个账号并看剩余额度，撞限时一键切号接着跑当前任务。",
    entryHint: "设置 → 账户 / 头像菜单",
    icon: "lock",
    order: 40,
  },
  {
    id: "kimicode-plus.cache-guard",
    category: "core",
    displayName: "缓存保活与续跑",
    shortDescription: "在右侧面板用 1–8 小时滚轮开启单次或常驻缓存保活，支持临期趁热压缩，遇限流暂停时额度刷新优先续跑原任务。",
    entryHint: "右侧面板「缓存保活」",
    icon: "database",
    order: 50,
  },
  {
    id: "kimicode-plus.profiles",
    category: "core",
    displayName: "项目配置方案",
    shortDescription: "按不同项目文件夹记住各自常用的模型和权限，切项目时一键套用。",
    entryHint: "右侧面板「项目配置方案」",
    icon: "file",
    order: 60,
  },

  // 2. 对话效率与协作
  {
    id: "kimicode-plus.kct",
    category: "workflow",
    displayName: "思考翻译",
    shortDescription: "把英文思考过程自动翻成中文，代码和链接不变，随时可切回原文。",
    entryHint: "回复里的「思考过程」块",
    icon: "chat",
    order: 110,
  },
  {
    id: "kimicode-plus.planner",
    category: "workflow",
    displayName: "方案规划",
    shortDescription: "从网页或本地项目整理需求方案，编辑确认后一键交给新对话执行。",
    entryHint: "右侧面板「方案规划」",
    icon: "handoff",
    order: 120,
  },
  {
    id: MULTI_SESSION_FEATURE_ID,
    category: "workflow",
    displayName: "会话并排",
    shortDescription: "在一个聊天窗口里最多并排显示 3 个对话，方便边看边对照。",
    entryHint: "顶栏会话信息 → 会话并排",
    icon: "overview",
    order: 130,
    builtinFeature: "multiSession",
  },
  {
    id: "kimicode-plus.snippets",
    category: "workflow",
    displayName: "提示词与收藏",
    shortDescription: "输入框一键插入常用提示词，收藏好回答，还能自动打码导出分享图。",
    entryHint: "输入框工具栏「提示词」",
    icon: "copy",
    order: 140,
  },
  {
    id: "kimicode-plus.pass",
    category: "workflow",
    displayName: "临时免确认",
    shortDescription: "在当前会话和目录内限时放行已选的只读操作，随时撤销。测试与构建仍需确认。",
    entryHint: "输入框工具栏「免确认」",
    icon: "check",
    order: 150,
  },
  {
    id: "kimicode-plus.browser-ext",
    category: "workflow",
    displayName: "浏览器扩展桥接",
    shortDescription: "把 Kimi Code 已配置的全部模型接入 Chrome / Edge 的 Kimi 官方浏览器扩展，支持网页划词替换，并与 KimiWork + 零冲突共存。",
    entryHint: "设置 → 通用 / 扩展插件",
    icon: "external",
    order: 160,
  },

  // 3. 自动执行与盯盘
  {
    id: "kimicode-plus.scheduler",
    category: "automation",
    displayName: "定时任务",
    shortDescription: "按设定的时间自动给指定项目发消息干活，电脑关机错过也能补跑。",
    entryHint: "左侧栏「定时任务」",
    icon: "clock",
    order: 210,
  },
  {
    id: "kimicode-plus.relay",
    category: "automation",
    displayName: "任务接力",
    shortDescription: "把任务拆成规划、开发、审查等几步，自动按顺序交给不同模型接着做。",
    entryHint: "左侧栏「任务接力」",
    icon: "play",
    order: 220,
  },
  {
    id: "kimicode-plus.cockpit",
    category: "automation",
    displayName: "任务总览",
    shortDescription: "一处查看正在跑、等你确认和需要排查的对话，也可以用悬浮小窗看进展。",
    entryHint: "左侧栏「任务总览」",
    icon: "overview",
    order: 230,
  },
  {
    id: "kimicode-plus.notifier",
    category: "automation",
    displayName: "消息推送与提示音",
    shortDescription: "任务跑完、报错或等你确认时，推到飞书、钉钉、手机或播放自定义铃声。",
    entryHint: "右侧面板「消息推送」",
    icon: "external",
    order: 240,
  },

  // 4. 排错与防踩坑
  {
    id: "kimicode-plus.guard",
    category: "diagnostics",
    displayName: "防卡死提醒",
    shortDescription: "后台体检工具连续失败、任务无进展和缓存命中下滑，给出原因和会话入口。",
    entryHint: "右侧面板「防卡死提醒」",
    icon: "alert",
    order: 310,
  },
  {
    id: "kimicode-plus.ledger",
    category: "diagnostics",
    displayName: "实测核对",
    shortDescription: "把 AI 真实跑过的构建测试命令列出来，核对它有没有真测，可导出报告。",
    entryHint: "右侧面板「实测核对」",
    icon: "check",
    order: 320,
  },
  {
    id: "kimicode-plus.worktree",
    category: "diagnostics",
    displayName: "分支冲突提醒",
    shortDescription: "多开对话改代码时，自动检查哪些分支改了同一个文件，提前提醒避免覆盖。",
    entryHint: "右侧面板「分支冲突」",
    icon: "link",
    order: 330,
  },
  {
    id: "kimicode-plus.diagnostics",
    category: "diagnostics",
    displayName: "MCP 与报错排查",
    shortDescription: "一键检查外部工具是否连得上，把反复重试的一堆报错归成最早的真实原因。",
    entryHint: "右侧面板「报错排查」",
    icon: "search",
    order: 340,
  },

  // 5. 界面与个性
  {
    id: "kimicode-plus.tweaks",
    category: "appearance",
    displayName: "外观与皮肤",
    shortDescription: "一键切换内置轻量配色模板与高度自定义主题款式，支持一图生皮、壁纸毛玻璃、宽屏字号微调与皮肤包导入导出。",
    entryHint: "右侧面板「外观与皮肤」 / 扩展设置",
    icon: "settings",
    order: 410,
  },
  {
    id: "kimicode-plus.pet",
    category: "appearance",
    displayName: "桌面宠物",
    shortDescription: "窗口里养一只会动的小像素宠，支持导入自定义形象，有审批时举牌提醒。",
    entryHint: "窗口右下角 / 右侧面板",
    icon: "plugins",
    order: 420,
  },
];

export const OFFICIAL_EXTENSION_META: Record<string, ExtensionMeta> = Object.fromEntries(
  OFFICIAL_EXTENSION_LIST.map(item => [item.id, item]),
);

export interface ResolvedExtensionMeta {
  id: string;
  category: PluginCategoryKey | "other";
  displayName: string;
  shortDescription: string;
  entryHint: string;
  icon: IconName;
  order: number;
  builtinFeature?: "multiSession";
}

export function resolveExtensionMeta(
  id: string,
  source?: {
    name?: string;
    description?: string;
    category?: string;
    entryHint?: string;
  } | null,
): ResolvedExtensionMeta {
  const known = OFFICIAL_EXTENSION_META[id];
  const backendCategory = source?.category && CATEGORY_SET.has(source.category)
    ? (source.category as PluginCategoryKey)
    : null;
  if (known) {
    return {
      id,
      category: backendCategory ?? known.category,
      displayName: known.displayName,
      shortDescription: source?.description?.trim() || known.shortDescription,
      entryHint: source?.entryHint?.trim() || known.entryHint,
      icon: known.icon,
      order: known.order,
      builtinFeature: known.builtinFeature,
    };
  }
  return {
    id,
    category: backendCategory ?? "other",
    displayName: source?.name?.trim() || id,
    shortDescription: source?.description?.trim() || "本地安装的第三方增强插件。",
    entryHint: source?.entryHint?.trim() || "扩展详情与对应宿主插槽",
    icon: "plugins",
    order: 900,
  };
}

export function compareExtensionOrder(
  a: { id: string; category?: string; name?: string },
  b: { id: string; category?: string; name?: string },
): number {
  const ma = resolveExtensionMeta(a.id, a);
  const mb = resolveExtensionMeta(b.id, b);
  const ca = CATEGORY_ORDER[ma.category] ?? 99;
  const cb = CATEGORY_ORDER[mb.category] ?? 99;
  if (ca !== cb) return ca - cb;
  if (ma.order !== mb.order) return ma.order - mb.order;
  return ma.displayName.localeCompare(mb.displayName, "zh-CN");
}

export function collectOfficialCatalogItems(
  updateItems: Record<string, PluginUpdateItem>,
  installedItems: readonly Pick<PluginRecord, "id" | "state">[],
): PluginUpdateItem[] {
  const installedActiveIds = new Set(
    installedItems.filter(item => item.state !== "UNINSTALLED").map(item => item.id),
  );
  return Object.values(updateItems)
    .filter(
      item =>
        item.installed === false
        && !installedActiveIds.has(item.pluginId),
    )
    .sort((a, b) =>
      compareExtensionOrder(
        { id: a.pluginId, category: a.category, name: a.name },
        { id: b.pluginId, category: b.category, name: b.name },
      ),
    );
}

export function describeOfficialCatalogItem(
  item: PluginUpdateItem,
  updateState?: PluginUpdateStatus["state"],
): {
  canOnlineInstall: boolean;
  needsManifestRefresh: boolean;
  blocked: boolean;
  blockedReason: string | null;
  actionLabel: string;
} {
  if (item.installAvailable === true) {
    const blocked = item.canApply === false;
    return {
      canOnlineInstall: !blocked,
      needsManifestRefresh: false,
      blocked,
      blockedReason: blocked ? (item.cannotApplyReason || "当前环境暂不满足安装条件") : null,
      actionLabel: blocked ? "暂不可安装" : "安装",
    };
  }
  const needsManifestRefresh = updateState !== "ready";
  if (needsManifestRefresh) {
    return {
      canOnlineInstall: false,
      needsManifestRefresh: true,
      blocked: false,
      blockedReason: null,
      actionLabel: "安装",
    };
  }
  return {
    canOnlineInstall: false,
    needsManifestRefresh: false,
    blocked: true,
    blockedReason: item.cannotApplyReason || "当前环境暂不满足安装条件",
    actionLabel: "暂不可安装",
  };
}

export type PluginStatusFilter = "all" | "installed" | "available";
export type PluginCategoryFilter = "all" | PluginCategoryKey;

export type CatalogCardItem =
  | {
      kind: "installed-plugin";
      id: string;
      meta: ResolvedExtensionMeta;
      plugin: PluginRecord;
      update?: PluginUpdateItem;
    }
  | {
      kind: "available-plugin";
      id: string;
      meta: ResolvedExtensionMeta;
      update: PluginUpdateItem;
    }
  | {
      kind: "builtin-feature";
      id: string;
      meta: ResolvedExtensionMeta;
      enabled: boolean;
    };

export interface CatalogGroup {
  key: PluginCategoryKey | "other";
  label: string;
  items: CatalogCardItem[];
}

export interface CatalogSection {
  key: "installed" | "available";
  label: string;
  count: number;
  items: CatalogCardItem[];
  groups: CatalogGroup[];
}

function groupCatalogCards(cards: readonly CatalogCardItem[]): CatalogGroup[] {
  const buckets = new Map<PluginCategoryKey | "other", CatalogCardItem[]>();
  for (const card of cards) {
    const list = buckets.get(card.meta.category) ?? [];
    list.push(card);
    buckets.set(card.meta.category, list);
  }
  const groups: CatalogGroup[] = [];
  for (const cat of PLUGIN_CATEGORIES) {
    const list = buckets.get(cat.key);
    if (list && list.length > 0) {
      groups.push({ key: cat.key, label: cat.label, items: list });
    }
  }
  const otherList = buckets.get("other");
  if (otherList && otherList.length > 0) {
    groups.push({ key: "other", label: "本地扩展", items: otherList });
  }
  return groups;
}

export function buildCatalogGroups(input: {
  installedPlugins: readonly PluginRecord[];
  updateItems: Record<string, PluginUpdateItem>;
  multiSessionEnabled: boolean;
  statusFilter: PluginStatusFilter;
  categoryFilter: PluginCategoryFilter;
}): {
  installedCount: number;
  availableCount: number;
  groups: CatalogGroup[];
  sections: CatalogSection[];
} {
  const activeInstalled = input.installedPlugins.filter(item => item.state !== "UNINSTALLED");
  const availableOfficial = collectOfficialCatalogItems(input.updateItems, activeInstalled);

  const allCards: CatalogCardItem[] = [];
  for (const plugin of activeInstalled) {
    const update = input.updateItems[plugin.id];
    const meta = resolveExtensionMeta(plugin.id, {
      name: plugin.name,
      description: plugin.description,
      category: plugin.category ?? update?.category,
      entryHint: plugin.entryHint ?? update?.entryHint,
    });
    allCards.push({
      kind: "installed-plugin",
      id: plugin.id,
      meta,
      plugin,
      update,
    });
  }
  for (const item of availableOfficial) {
    const meta = resolveExtensionMeta(item.pluginId, {
      name: item.name,
      description: item.description,
      category: item.category,
      entryHint: item.entryHint,
    });
    allCards.push({
      kind: "available-plugin",
      id: item.pluginId,
      meta,
      update: item,
    });
  }
  allCards.push({
    kind: "builtin-feature",
    id: MULTI_SESSION_FEATURE_ID,
    meta: resolveExtensionMeta(MULTI_SESSION_FEATURE_ID),
    enabled: input.multiSessionEnabled,
  });

  const isInstalledCard = (card: CatalogCardItem) =>
    card.kind === "installed-plugin" || (card.kind === "builtin-feature" && card.enabled);

  const installedCount = allCards.filter(isInstalledCard).length;
  const availableCount = allCards.length - installedCount;

  const filtered = allCards.filter(card => {
    if (input.statusFilter === "installed" && !isInstalledCard(card)) return false;
    if (input.statusFilter === "available" && isInstalledCard(card)) return false;
    if (input.categoryFilter !== "all" && card.meta.category !== input.categoryFilter) return false;
    return true;
  });

  filtered.sort((a, b) =>
    compareExtensionOrder(
      { id: a.id, category: a.meta.category, name: a.meta.displayName },
      { id: b.id, category: b.meta.category, name: b.meta.displayName },
    ),
  );

  const groups = groupCatalogCards(filtered);
  const installedItems = filtered.filter(isInstalledCard);
  const availableItems = filtered.filter(card => !isInstalledCard(card));
  const sections: CatalogSection[] = [];
  if (installedItems.length > 0) {
    sections.push({
      key: "installed",
      label: "已安装插件",
      count: installedItems.length,
      items: installedItems,
      groups: groupCatalogCards(installedItems),
    });
  }
  if (availableItems.length > 0) {
    sections.push({
      key: "available",
      label: "未安装插件",
      count: availableItems.length,
      items: availableItems,
      groups: groupCatalogCards(availableItems),
    });
  }

  return { installedCount, availableCount, groups, sections };
}

export interface PluginSettingsSnapshotCache {
  list: PluginList | null;
  updates: PluginUpdateStatus | null;
  features: AddonFeatures | null;
  extBridge: ExtBridgeState | null;
}

export const pluginSettingsCache: PluginSettingsSnapshotCache = {
  list: null,
  updates: null,
  features: null,
  extBridge: null,
};

export function resetPluginSettingsCache(): void {
  pluginSettingsCache.list = null;
  pluginSettingsCache.updates = null;
  pluginSettingsCache.features = null;
  pluginSettingsCache.extBridge = null;
}

export const BROWSER_EXT_NOTICE_ID = "v0.2.30-browser-ext";
export const FEATURE_NOTICE_DISMISS_KEY = "ekd.featureNoticeDismissed";

export function isBrowserExtSpotlightDismissed(
  storage: {
    localStorage?: Pick<Storage, "getItem"> | null;
    sessionStorage?: Pick<Storage, "getItem"> | null;
  } = typeof window !== "undefined" ? window : {},
): boolean {
  try {
    if (storage.sessionStorage?.getItem(FEATURE_NOTICE_DISMISS_KEY) === BROWSER_EXT_NOTICE_ID) {
      return true;
    }
  } catch {
    // ignore storage errors
  }
  try {
    const raw = storage.localStorage?.getItem(FEATURE_NOTICE_DISMISS_KEY);
    if (!raw) return false;
    if (raw === BROWSER_EXT_NOTICE_ID) return true;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.includes(BROWSER_EXT_NOTICE_ID);
  } catch {
    return false;
  }
}

export function markBrowserExtSpotlightDismissed(
  storage: {
    localStorage?: Pick<Storage, "getItem" | "setItem"> | null;
    sessionStorage?: Pick<Storage, "setItem"> | null;
  } = typeof window !== "undefined" ? window : {},
): void {
  try {
    const raw = storage.localStorage?.getItem(FEATURE_NOTICE_DISMISS_KEY);
    const seen = new Set<string>();
    if (raw === BROWSER_EXT_NOTICE_ID) {
      seen.add(raw);
    } else if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          if (typeof item === "string" && item) seen.add(item);
        }
      }
    }
    seen.add(BROWSER_EXT_NOTICE_ID);
    storage.localStorage?.setItem(FEATURE_NOTICE_DISMISS_KEY, JSON.stringify([...seen]));
  } catch {
    // ignore storage errors
  }
  try {
    storage.sessionStorage?.setItem(FEATURE_NOTICE_DISMISS_KEY, BROWSER_EXT_NOTICE_ID);
  } catch {
    // ignore storage errors
  }
  try {
    if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
      window.dispatchEvent(new CustomEvent("ekd:feature-notice-seen"));
    }
  } catch {
    // ignore
  }
}

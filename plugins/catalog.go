package plugins

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// OfficialCatalogEntry is the offline guidance metadata for one official plugin.
// It carries no module bytes: the core presents it before any online check so the
// page can offer on-demand first installs, and the signed catalog fills in the
// verifiable archive metadata after a successful check.
type OfficialCatalogEntry struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Description    string   `json:"description,omitempty"`
	Version        string   `json:"version"`
	APIVersion     int      `json:"apiVersion,omitempty"`
	MinCoreVersion string   `json:"minCoreVersion,omitempty"`
	HostVersions   []string `json:"hostVersions,omitempty"`
	Capabilities   []string `json:"capabilities,omitempty"`
	Recommended    bool     `json:"recommended,omitempty"`
}

// officialCatalog mirrors the shipped plugins/<dir> manifests. Keep every entry
// in step with the plugin directory it names; the digest tests catch drift.
var officialCatalog = []OfficialCatalogEntry{
	{
		ID:           "kimicode-plus.monitor",
		Name:         "Monitor",
		Version:      "1.1.4",
		APIVersion:   1,
		Description:  "复刻自 kimi-code-monitor 桌面版的模块化侧边栏：Rive 蓝球形象、5h 与每周额度条、加油包与外部供应商余额、每日用量与会话逐轮统计、三区拖拽与迷你模式。",
		HostVersions: []string{"1.*"},
		Capabilities: []string{"metrics:read", "ui:sidebar", "ui:settings", "storage"},
		Recommended:  true,
	},
	{
		ID:             "kimicode-plus.planner",
		Name:           "规划",
		Version:        "1.0.9",
		APIVersion:     2,
		Description:    "右侧面板里的规划：网页来源按站点去噪提取对话并提供直接提取与可选模型归纳双入口，本地来源使用核心规划引擎，结果经可编辑预览交接给 Code 会话。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:layout", "browser:view", "planner:run", "handoff", "models:read", "sessions:read", "commands", "storage"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.scheduler",
		Name:           "定时任务",
		Version:        "1.1.2",
		APIVersion:     2,
		Description:    "按时间自动在指定目录新建会话或向已有会话投递提示词，支持错过补跑、已读归档、成本护栏、提示词变量、运行前校验与只读分析模板。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:sidebar-nav", "ui:main-area", "ui:entry", "ui:right-panel", "sessions:read", "models:read", "schedule:manage"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.kct",
		Name:           "思考内容翻译",
		Version:        "1.0.10",
		APIVersion:     1,
		Description:    "为思考内容提供内嵌翻译：展开思考块后按段落翻译，代码块与链接保持原样，可随时切回原文。移植自独立版 kimi-cot-translate。自定义公网 HTTPS 或本机服务会接收待翻译的内容，请确认端点归属。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:thinking", "ui:settings", "storage", "net:edge.microsoft.com", "net:translate.googleapis.com", "net:https", "net:127.0.0.1", "net:::1", "net:localhost", "credentials:translator"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.accounts",
		Name:           "多账号管理",
		Version:        "1.1.0",
		APIVersion:     2,
		Description:    "管理多个 Kimi Code 账号与周期额度，支持忙碌预检、原子安全切号，以及 429 撞限时经确认切号并续跑。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:settings", "ui:settings-slot", "ui:floating", "accounts:read", "accounts:manage", "metrics:read", "sessions:read", "sessions:send", "storage", "commands"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.agent-config",
		Name:           "智能体与权限配置",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "管理子代理模型池与优先级排序、子代理超时与单轮最大步数、工具权限规则以及危险命令防护，通过带版本校验的受控原语安全写入配置。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:settings", "ui:settings-slot", "config:read", "config:agent:write", "models:read", "commands"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.cache-guard",
		Name:           "缓存保活与续跑",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "监控会话缓存命中与节省指标，配置全局与单会话空闲缓存保活策略以及 429 额度恢复自动续跑。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:settings", "ui:settings-slot", "ui:composer-toolbar", "ui:floating", "metrics:read", "automation:manage", "recovery:manage", "commands"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.model-config",
		Name:           "模型能力与上限",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "查看并精细配置各服务商模型的能力标签（推理/图片/视频）、思考力度、上下文窗口与最大输出上限，支持官方推荐参数一键套用与批量保存。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:settings", "ui:settings-slot", "ui:provider-form", "models:read", "models:write", "commands"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.cockpit",
		Name:           "Agent 驾驶舱",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "跨会话高优态势驾驶舱与置顶迷你监视条：一屏聚焦待审批交互、异常/卡住任务与运行中会话，支持免切会话直接审批、一键中止与屏幕角落置顶监视条。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:sidebar-nav", "ui:main-area", "ui:right-panel", "ui:hud", "ui:floating", "sessions:read", "sessions:approve", "sessions:abort", "metrics:read", "commands", "storage"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.guard",
		Name:           "会话护栏与看门狗",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "面向日常会话的三重安全护栏：同类工具连续失败自动熔断提醒、后台任务卡死告警与一键终止、缓存失效率异常预警。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:floating", "ui:settings", "sessions:read", "sessions:history", "sessions:abort", "metrics:read", "storage", "commands"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.relay",
		Name:           "工作流接力",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "条件式多步工作流接力：将 2–4 个跨模型阶段（如规划 → 实现 → 审查 → 验收）编排为带门禁条件的接力链，支持无错自动续跑或人工放行、自动交接上下文。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:sidebar-nav", "ui:main-area", "ui:right-panel", "ui:entry", "sessions:read", "sessions:send", "handoff", "models:read", "storage", "commands"},
	},
	{
		ID:             "kimicode-plus.ledger",
		Name:           "验收账本",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "从会话记录自动聚合真实执行过的构建/测试命令与退出码，清晰区分真实命令结果与模型自述宣称，支持一键导出 Markdown 验收块。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:main-area", "sessions:read", "sessions:history", "storage", "commands"},
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.notifier",
		Name:           "Webhook 推送与提示音",
		Version:        "1.1.0",
		APIVersion:     2,
		Description:    "面向飞书、钉钉、Telegram、Bark 与自定义 HTTPS Webhook 的分事件外推通知：渠道凭据加密保存在核心凭据库，出站由核心签名代理发送，支持静默时段、防抖过滤与基于独立 Blob 存储的自定义音频提示音。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:settings", "sessions:read", "metrics:read", "storage", "storage:blob", "credentials:notifier-channels", "net:https", "commands"},
	},
	{
		ID:             "kimicode-plus.diagnostics",
		Name:           "MCP 诊断与失败归因",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "一站式 MCP 服务连通性诊断与工具失败根因归并：展示 MCP 状态与一键探测，并将多轮工具重试自动折叠归并到首个真实失败根因。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:main-area", "sessions:read", "sessions:history", "mcp:probe", "storage", "commands"},
	},
	{
		ID:             "kimicode-plus.pet",
		Name:           "桌面宠物",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "独立轻量桌面宠物：内置精致像素小宠并兼容 Codex 9/11 行精灵图集，支持本地导入 .zip/.webp/.png 图集存储，可选联动会话与驾驶舱状态，点击待审批气泡直达会话。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:floating", "ui:entry", "ui:right-panel", "sessions:read", "storage", "storage:blob", "commands"},
	},
	{
		ID:             "kimicode-plus.pass",
		Name:           "会话限时通行证",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "仅对当前会话签发带倒计时的安全命令临时放行通行证（如 30 分钟内放行当前目录测试或只读命令），严守危险命令硬熔断，到期自动作废，绝不写入全局配置。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:composer-toolbar", "sessions:read", "sessions:approve", "storage", "commands"},
	},
	{
		ID:             "kimicode-plus.profiles",
		Name:           "工作区配置预设",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "按项目目录绑定默认模型、子代理模型池与权限规则预设；切换项目或新建会话时自动匹配对应预设，经确认一键套用。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:floating", "config:read", "config:write", "config:agent:write", "models:read", "sessions:read", "storage", "commands"},
	},
	{
		ID:             "kimicode-plus.tweaks",
		Name:           "外观微调",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "零数据权限外观微调：支持对话区宽屏模式、承接安全闸保护的侧栏去 Logo 整理、自定义强调主题色与紧凑排版密度，停用后完整还原。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:settings", "storage"},
	},
	{
		ID:             "kimicode-plus.worktree",
		Name:           "Worktree 管家与冲突预警",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "严格只读的 Git Worktree 全景管家与跨会话文件冲突雷达：自动巡检活跃会话所属工作树与改动文件，提前预警多会话修改同一文件或共用工作树的风险。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "workspace:read", "sessions:read", "storage", "commands"},
	},
	{
		ID:             "kimicode-plus.snippets",
		Name:           "会话摘录与提示词库",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "集日常提示词库、跨会话消息书签与自动脱敏 Markdown/对话分享卡导出于一体，支持输入框工具栏一键插入提示词并保护敏感凭据不外泄。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:composer-toolbar", "sessions:read", "sessions:history", "storage", "commands"},
		Recommended:    true,
	},
}

// OfficialCatalog returns the lightweight built-in guidance for every official
// plugin. The list is compiled in, so it is available offline and before the
// first signed-catalog check; it never carries archives or digests, which only
// the signed catalog can vouch for.
func OfficialCatalog() []OfficialCatalogEntry {
	out := make([]OfficialCatalogEntry, len(officialCatalog))
	copy(out, officialCatalog)
	return out
}

// CheckOfficialIDSet verifies a loaded plugin set matches the official catalog
// exactly: every official plugin must be present, and nothing outside the
// catalog may sneak into a signed release. Packaging runs this before signing so
// an unregistered development plugin in the repository directory fails the build
// instead of silently shipping inside plugins-manifest.json.
func CheckOfficialIDSet(loaded map[string]map[string][]byte) error {
	official := map[string]bool{}
	for _, item := range officialCatalog {
		official[item.ID] = true
	}
	var missing, extra []string
	for id := range official {
		if _, ok := loaded[id]; !ok {
			missing = append(missing, id)
		}
	}
	for id := range loaded {
		if !official[id] {
			extra = append(extra, id)
		}
	}
	sort.Strings(missing)
	sort.Strings(extra)
	if len(missing) > 0 {
		return fmt.Errorf("missing official plugins: %s", strings.Join(missing, ", "))
	}
	if len(extra) > 0 {
		return fmt.Errorf("unregistered plugins not present in the official catalog: %s", strings.Join(extra, ", "))
	}
	return nil
}

// v0214HistoricDigests records the directory digests the v0.2.14 release
// distributed (commit 3e14029). Upgrades from that build must keep accepting the
// already-installed copies, or every v2 plugin silently drops to v1 grants
// before its first online update lands.
var v0214HistoricDigests = map[string][]string{
	"kimicode-plus.kct":       {"3c33388443bf0c3cc38a64c15b16c08a0cbbf31ab138314c90a89c90f93e3f96"},
	"kimicode-plus.monitor":   {"70e185c64e601eae27fd8c1b884e56a31ba9a0f0badb1579639f40f182b5e75b"},
	"kimicode-plus.planner":   {"51a0e0a6733a77d6cb0fee1bb7b178ade5851c9e9ac72c2b164738abaa8e4056"},
	"kimicode-plus.scheduler": {"382c33716c42fb036d8dd096c5a54de5510eda75810c6d05899bf7d0bc073c19"},
}

// CurrentOfficialVersions pins the version each current digest belongs to. A
// historic digest is trusted only while the installed manifest still claims that
// version, so a stale value can never bless unrelated or modified content.
var currentOfficialVersions = map[string]string{
	"kimicode-plus.accounts":     "1.1.0",
	"kimicode-plus.agent-config": "1.0.0",
	"kimicode-plus.cache-guard":  "1.0.0",
	"kimicode-plus.cockpit":      "1.0.0",
	"kimicode-plus.diagnostics":  "1.0.0",
	"kimicode-plus.guard":        "1.0.0",
	"kimicode-plus.kct":          "1.0.10",
	"kimicode-plus.ledger":       "1.0.0",
	"kimicode-plus.model-config": "1.0.0",
	"kimicode-plus.monitor":      "1.1.4",
	"kimicode-plus.notifier":     "1.1.0",
	"kimicode-plus.pass":         "1.0.0",
	"kimicode-plus.pet":          "1.0.0",
	"kimicode-plus.planner":      "1.0.9",
	"kimicode-plus.profiles":     "1.0.0",
	"kimicode-plus.relay":        "1.0.0",
	"kimicode-plus.scheduler":    "1.1.2",
	"kimicode-plus.snippets":     "1.0.0",
	"kimicode-plus.tweaks":       "1.0.0",
	"kimicode-plus.worktree":     "1.0.0",
}

// CurrentOfficialDigests holds the content digest of each official plugin in the
// repository. The digest is SHA-256 over the directory's sorted relative paths
// and bytes (ContentDigest's canonical form), so any shipped file change moves
// it; the digest tests fail until this table is refreshed.
var CurrentOfficialDigests = map[string]string{
	"kimicode-plus.accounts":     "1131df902e18e31bfea060729499db82104bc3dc1b36c4c650605c20459acdab",
	"kimicode-plus.agent-config": "04ac40982c88c1d634e6cd6ad740700fb12e74a9dffebcd091912641355d0ec9",
	"kimicode-plus.cache-guard":  "d2345faa72f0475944ef411db0528221479f5da6a29df62bac312b77e149fad8",
	"kimicode-plus.cockpit":      "4394e8295f930bb5cf8a816b1800607143d083f06994f8fab5c79dedae55a174",
	"kimicode-plus.diagnostics":  "c3d110b3e0c693db21bd129c7beb5b3759c088717bb186a1626e73d5c0c00cdf",
	"kimicode-plus.guard":        "703319bcd3d4d8598e111a2ed74829b1b6a7baaede131d8946c68fdf82d6eb83",
	"kimicode-plus.kct":          "83943144cc7a396ff0dde05ca0606e5412cfa47a97eaf2645fe000538d506e04",
	"kimicode-plus.ledger":       "a5df32a91f6fb6491fbba252809e5ceff411cbe89fd5a8ff83d254ba9b264241",
	"kimicode-plus.model-config": "9a2f5b900d892d9cbb26c40b6b3f0c24a55ef143859f3a2344c321639a6bf8d3",
	"kimicode-plus.monitor":      "9ac347ab422b613699b30e1b21d8dc8cecb0bd172bffca7294b645b0c08c68eb",
	"kimicode-plus.notifier":     "8af635eab586528cd8f48e6f6bcf262457ce4a5a6e14f32b6b2e37c3517763ba",
	"kimicode-plus.pass":         "6bb627b21c7cf80d8a3252ffb85f67fb0a830351b231bfa3bb461b48960a1ccb",
	"kimicode-plus.pet":          "491c453bc11b247a57ebcf9f135597743a27827766f78836e757eac30135962d",
	"kimicode-plus.planner":      "7783530f28606c40e50f222b2082e6f904ce688c4bb2a9e8824f002a5c07c0b1",
	"kimicode-plus.profiles":     "7af1eb3adee9922a4f4b18c95f48957a7ad89d7fdc8be9674e3f3c06b194249a",
	"kimicode-plus.relay":        "171d2f32b2f0cc312fcd3235afb31b019ad62ac1b9907cf93374795dc9b2eddd",
	"kimicode-plus.scheduler":    "669d3d37293b5ccbe6085a6b287d63aaa81f285a0cafa88205c6f6d4dd0da4ab",
	"kimicode-plus.snippets":     "9e639b669bb017acfc45cbc123badbaea5a7ba82dc0b7a52e36cf128208755b8",
	"kimicode-plus.tweaks":       "873d8bc0098b265716b77ade6e081e8f9d6dc20fe868cefe6dbe8e23ffd6c77e",
	"kimicode-plus.worktree":     "163922680d9b6ece6e2a53693611cbb600a511109c857fbc23e606af08dee0c6",
}

// OfficialDigestSets returns the build-time allowlist of official plugin
// content, as plugin id → {historic version → digests, current version →
// digest}. A historic digest only blesses an install whose manifest still
// claims the version that shipped it, so the manager can pin digests to
// versions without re-deriving them here.
func OfficialDigestSets() (map[string]map[string][]string, error) {
	ids := make([]string, 0, len(currentOfficialVersions)+len(v0214HistoricDigests))
	for id := range currentOfficialVersions {
		ids = append(ids, id)
	}
	for id := range v0214HistoricDigests {
		if _, seen := currentOfficialVersions[id]; !seen {
			ids = append(ids, id)
		}
	}
	sort.Strings(ids)
	out := make(map[string]map[string][]string, len(ids))
	for _, id := range ids {
		versions := make(map[string][]string, len(v0214HistoricDigests[id])+1)
		for _, digest := range v0214HistoricDigests[id] {
			// The historic digest ships with the version the v0.2.14 release had;
			// the digest table and the version pin move together.
			versions[officialV0214Versions[id]] = append(versions[officialV0214Versions[id]], digest)
		}
		if digest, ok := CurrentOfficialDigests[id]; ok {
			versions[currentOfficialVersions[id]] = append(versions[currentOfficialVersions[id]], digest)
		}
		out[id] = versions
	}
	return out, nil
}

// officialV0214Versions pins the version each historic digest shipped as.
var officialV0214Versions = map[string]string{
	"kimicode-plus.kct":       "1.0.9",
	"kimicode-plus.monitor":   "1.1.3",
	"kimicode-plus.planner":   "1.0.8",
	"kimicode-plus.scheduler": "1.1.1",
}

// OfficialDigests keeps the single-digest contract the original manager options
// used: the digest each official plugin currently ships. Historic digests stay
// in OfficialDigestSets, which is what the manager consults.
func OfficialDigests() (map[string]string, error) {
	out := make(map[string]string, len(CurrentOfficialDigests))
	for id, digest := range CurrentOfficialDigests {
		out[id] = digest
	}
	return out, nil
}

// skippedPluginDir reports whether a repository directory is not a shippable
// official plugin: the hello template, the monitor build sources and any dot
// directory stay out of every packaged release.
func skippedPluginDir(name string) bool {
	return strings.HasPrefix(name, ".") || name == "example-hello" || name == "monitor-src"
}

// LoadDiskPlugins scans dir for official plugin directories (a directory that
// contains a plugin.json). It is the packaging entry point now that the core no
// longer embeds the plugin sources, and it skips the template and build-source
// directories that are not shippable plugins. Everything a plugin directory
// contains must be a plain directory or regular file: a symlink or any other
// special entry would make the packaged bytes diverge from what the directory
// shows on disk, so it is refused outright.
func LoadDiskPlugins(dir string) (map[string]map[string][]byte, error) {
	cleaned := filepath.Clean(dir)
	dirInfo, err := os.Lstat(cleaned)
	if err != nil {
		return nil, err
	}
	if dirInfo.Mode()&os.ModeSymlink != 0 {
		return nil, fmt.Errorf("plugins directory %s must not be a symlink", dir)
	}
	if !dirInfo.IsDir() {
		return nil, fmt.Errorf("plugins directory %s is not a directory", dir)
	}
	dirRoot, err := os.OpenRoot(cleaned)
	if err != nil {
		return nil, err
	}
	defer dirRoot.Close()

	topFile, err := dirRoot.Open(".")
	if err != nil {
		return nil, err
	}
	topStat, err := topFile.Stat()
	if err != nil {
		_ = topFile.Close()
		return nil, err
	}
	if !topStat.IsDir() || !os.SameFile(dirInfo, topStat) {
		_ = topFile.Close()
		return nil, fmt.Errorf("plugins directory %s changed while opening", dir)
	}
	entries, err := topFile.ReadDir(-1)
	_ = topFile.Close()
	if err != nil {
		return nil, err
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].Name() < entries[j].Name() })

	out := map[string]map[string][]byte{}
	for _, entry := range entries {
		name := entry.Name()
		if skippedPluginDir(name) {
			continue
		}
		info, err := dirRoot.Lstat(name)
		if err != nil {
			return nil, err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return nil, fmt.Errorf("plugin directory %s must not be a symlink", name)
		}
		if !info.IsDir() {
			continue
		}
		pkgRoot, err := dirRoot.OpenRoot(name)
		if err != nil {
			return nil, err
		}
		files, err := readPlainPluginTree(pkgRoot, name, info)
		_ = pkgRoot.Close()
		if err != nil {
			return nil, err
		}
		raw, hasManifest := files["plugin.json"]
		if !hasManifest {
			continue
		}
		var header struct {
			ID string `json:"id"`
		}
		if err := json.Unmarshal(raw, &header); err != nil {
			return nil, fmt.Errorf("plugin %s has an unreadable manifest: %w", name, err)
		}
		if header.ID == "" {
			return nil, fmt.Errorf("plugin %s has no id", name)
		}
		if _, duplicate := out[header.ID]; duplicate {
			return nil, fmt.Errorf("plugin id %s appears twice under %s", header.ID, dir)
		}
		out[header.ID] = files
	}
	return out, nil
}

// readPlainPluginTree validates and reads a plugin directory in a single pass
// under confined per-directory os.Root handles, verifying each opened directory
// and file against Lstat via os.SameFile and addressing every child strictly by
// its direct name inside its pinned parent os.Root so no parent-path swap or
// check-then-read TOCTOU window can succeed.
func readPlainPluginTree(root *os.Root, label string, expectedRootInfo os.FileInfo) (map[string][]byte, error) {
	files := map[string][]byte{}
	var walkRoot func(relDir string, dirRoot *os.Root, expectedInfo os.FileInfo) error
	walkRoot = func(relDir string, dirRoot *os.Root, expectedInfo os.FileInfo) error {
		d, err := dirRoot.Open(".")
		if err != nil {
			return fmt.Errorf("plugin %s is unreadable: %w", label, err)
		}
		dStat, err := d.Stat()
		if err != nil {
			_ = d.Close()
			return fmt.Errorf("plugin %s is unreadable: %w", label, err)
		}
		if !dStat.IsDir() || (expectedInfo != nil && !os.SameFile(expectedInfo, dStat)) {
			_ = d.Close()
			return fmt.Errorf("plugin %s: directory %s changed while opening", label, relDir)
		}
		children, err := d.ReadDir(-1)
		_ = d.Close()
		if err != nil {
			return fmt.Errorf("plugin %s is unreadable: %w", label, err)
		}
		sort.Slice(children, func(i, j int) bool { return children[i].Name() < children[j].Name() })
		for _, child := range children {
			name := child.Name()
			relPath := name
			if relDir != "." {
				relPath = relDir + "/" + name
			}
			linfo, err := dirRoot.Lstat(name)
			if err != nil {
				return fmt.Errorf("plugin %s: entry %s: %w", label, relPath, err)
			}
			lmode := linfo.Mode()
			if lmode&os.ModeSymlink != 0 {
				return fmt.Errorf("plugin %s contains a symlink at %s; packaging only accepts plain files and directories", label, relPath)
			}
			if !lmode.IsDir() && !lmode.IsRegular() {
				return fmt.Errorf("plugin %s contains a non-regular file at %s (mode %s); packaging only accepts plain files and directories", label, relPath, lmode)
			}
			if lmode.IsDir() {
				subRoot, err := dirRoot.OpenRoot(name)
				if err != nil {
					return fmt.Errorf("plugin %s: open dir %s: %w", label, relPath, err)
				}
				walkErr := walkRoot(relPath, subRoot, linfo)
				_ = subRoot.Close()
				if walkErr != nil {
					return walkErr
				}
				continue
			}
			f, err := dirRoot.Open(name)
			if err != nil {
				return fmt.Errorf("plugin %s: open %s: %w", label, relPath, err)
			}
			fInfo, err := f.Stat()
			if err != nil {
				_ = f.Close()
				return fmt.Errorf("plugin %s: stat %s: %w", label, relPath, err)
			}
			if !os.SameFile(linfo, fInfo) {
				_ = f.Close()
				return fmt.Errorf("plugin %s: entry %s changed while opening", label, relPath)
			}
			if !fInfo.Mode().IsRegular() {
				_ = f.Close()
				return fmt.Errorf("plugin %s contains a non-regular file at %s (mode %s); packaging only accepts plain files and directories", label, relPath, fInfo.Mode())
			}
			data, err := io.ReadAll(f)
			_ = f.Close()
			if err != nil {
				return fmt.Errorf("plugin %s: read %s: %w", label, relPath, err)
			}
			files[relPath] = data
		}
		return nil
	}
	if err := walkRoot(".", root, expectedRootInfo); err != nil {
		return nil, err
	}
	return files, nil
}

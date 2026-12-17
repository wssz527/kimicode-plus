package plugins

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"enhancedkimi/internal/pluginpackage"
)

// OfficialCatalogEntry is the offline guidance metadata for one official plugin.
// It carries no module bytes: the core presents it before any online check so the
// page can offer on-demand first installs, and the signed catalog fills in the
// verifiable archive metadata after a successful check.
type OfficialCatalogEntry struct {
	ID               string   `json:"id"`
	Name             string   `json:"name"`
	Description      string   `json:"description,omitempty"`
	Version          string   `json:"version"`
	APIVersion       int      `json:"apiVersion,omitempty"`
	MinCoreVersion   string   `json:"minCoreVersion,omitempty"`
	HostVersions     []string `json:"hostVersions,omitempty"`
	Capabilities     []string `json:"capabilities,omitempty"`
	Category         string   `json:"category,omitempty"`
	EntryHint        string   `json:"entryHint,omitempty"`
	DefaultInstalled bool     `json:"defaultInstalled,omitempty"`
	Recommended      bool     `json:"recommended,omitempty"`
}

// officialCatalog mirrors the shipped plugins/<dir> manifests. Keep every entry
// in step with the plugin directory it names; the digest tests catch drift.
var officialCatalog = []OfficialCatalogEntry{
	{
		ID:               "kimicode-plus.monitor",
		Name:             "Monitor",
		Version:          "1.1.10",
		APIVersion:       1,
		Description:      "在左侧栏底部常驻显示 5 小时/每周额度、每日用量和外部余额。",
		MinCoreVersion:   "0.2.30",
		HostVersions:     []string{"1.*"},
		Capabilities:     []string{"metrics:read", "ui:sidebar", "ui:settings", "storage"},
		Category:         "core",
		EntryHint:        "左侧栏底部额度看板",
		DefaultInstalled: true,
		Recommended:      true,
	},
	{
		ID:             "kimicode-plus.planner",
		Name:           "方案规划",
		Version:        "1.0.13",
		APIVersion:     2,
		Description:    "从网页或本地项目整理需求方案，编辑确认后一键交给新对话执行。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:layout", "browser:view", "planner:run", "handoff", "models:read", "sessions:read", "commands", "storage"},
		Category:       "workflow",
		EntryHint:      "右侧面板「方案规划」",
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.scheduler",
		Name:           "定时任务",
		Version:        "1.1.4",
		APIVersion:     2,
		Description:    "按设定的时间自动给指定项目发消息干活，电脑关机错过也能补跑。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:sidebar-nav", "ui:main-area", "ui:entry", "ui:right-panel", "sessions:read", "models:read", "schedule:manage"},
		Category:       "automation",
		EntryHint:      "左侧栏「定时任务」",
		Recommended:    true,
	},
	{
		ID:               "kimicode-plus.kct",
		Name:             "思考翻译",
		Version:          "1.0.12",
		APIVersion:       1,
		Description:      "把英文思考过程自动翻成中文，代码和链接不变，随时可切回原文。",
		MinCoreVersion:   "0.2.15",
		HostVersions:     []string{"1.*"},
		Capabilities:     []string{"ui:thinking", "ui:settings", "storage", "net:edge.microsoft.com", "net:translate.googleapis.com", "net:https", "net:127.0.0.1", "net:::1", "net:localhost", "credentials:translator"},
		Category:         "workflow",
		EntryHint:        "回复里的「思考过程」块",
		DefaultInstalled: true,
		Recommended:      true,
	},
	{
		ID:             "kimicode-plus.accounts",
		Name:           "多账号切换",
		Version:        "1.1.4",
		APIVersion:     2,
		Description:    "同时登录多个账号并看剩余额度，撞限时一键切号接着跑当前任务。",
		MinCoreVersion: "0.2.25",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:settings", "ui:settings-slot", "ui:floating", "accounts:read", "accounts:manage", "metrics:read", "sessions:read", "sessions:send", "storage", "commands"},
		Category:       "core",
		EntryHint:      "设置 → 账户 / 头像菜单",
		Recommended:    true,
	},
	{
		ID:               "kimicode-plus.agent-config",
		Name:             "子代理与权限",
		Version:          "1.0.3",
		APIVersion:       2,
		Description:      "设置子代理的模型顺序、运行步数上限，以及危险命令的拦截规则。",
		MinCoreVersion:   "0.2.15",
		HostVersions:     []string{"1.*"},
		Capabilities:     []string{"ui:settings", "ui:settings-slot", "config:read", "config:agent:write", "models:read", "commands"},
		Category:         "core",
		EntryHint:        "设置 → 智能体与会话",
		DefaultInstalled: true,
		Recommended:      true,
	},
	{
		ID:             "kimicode-plus.cache-guard",
		Name:           "缓存保活与续跑",
		Version:        "1.0.6",
		APIVersion:     2,
		Description:    "在右侧面板用 1–8 小时滚轮开启单次或常驻缓存保活，支持临期趁热压缩，遇限流暂停时额度刷新优先续跑原任务。",
		MinCoreVersion: "0.2.27",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:settings", "metrics:read", "automation:manage", "recovery:manage", "commands"},
		Category:       "core",
		EntryHint:      "右侧面板「缓存保活」",
		Recommended:    true,
	},
	{
		ID:               "kimicode-plus.model-config",
		Name:             "模型能力配置",
		Version:          "1.0.3",
		APIVersion:       2,
		Description:      "给各家模型设置识图、思考深度和字数上限，支持一键套用推荐值。",
		MinCoreVersion:   "0.2.15",
		HostVersions:     []string{"1.*"},
		Capabilities:     []string{"ui:settings", "ui:provider-form", "models:read", "models:write", "commands"},
		Category:         "core",
		EntryHint:        "设置 → 模型供应商",
		DefaultInstalled: true,
		Recommended:      true,
	},
	{
		ID:             "kimicode-plus.cockpit",
		Name:           "任务总览",
		Version:        "1.0.9",
		APIVersion:     2,
		Description:    "一处查看正在跑、等你确认和需要排查的对话，也可以用悬浮小窗看进展。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:sidebar-nav", "ui:main-area", "ui:right-panel", "ui:hud", "ui:floating", "sessions:read", "sessions:approve", "sessions:abort", "metrics:read", "commands", "storage"},
		Category:       "automation",
		EntryHint:      "左侧栏「任务总览」",
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.guard",
		Name:           "防卡死提醒",
		Version:        "1.0.5",
		APIVersion:     2,
		Description:    "后台体检工具连续失败、任务无进展和缓存命中下滑，给出原因和会话入口。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:floating", "ui:settings", "sessions:read", "sessions:history", "sessions:abort", "metrics:read", "storage", "commands"},
		Category:       "diagnostics",
		EntryHint:      "右侧面板「防卡死提醒」",
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.relay",
		Name:           "任务接力",
		Version:        "1.0.5",
		APIVersion:     2,
		Description:    "把任务拆成规划、开发、审查等几步，自动按顺序交给不同模型接着做。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:sidebar-nav", "ui:main-area", "ui:right-panel", "ui:entry", "sessions:read", "sessions:send", "handoff", "models:read", "metrics:read", "storage", "commands"},
		Category:       "automation",
		EntryHint:      "左侧栏「任务接力」",
	},
	{
		ID:             "kimicode-plus.ledger",
		Name:           "实测核对",
		Version:        "1.0.4",
		APIVersion:     2,
		Description:    "把 AI 真实跑过的构建测试命令列出来，核对它有没有真测，可导出报告。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:main-area", "sessions:read", "sessions:history", "storage", "commands"},
		Category:       "diagnostics",
		EntryHint:      "右侧面板「实测核对」",
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.notifier",
		Name:           "消息推送与提示音",
		Version:        "1.1.4",
		APIVersion:     2,
		Description:    "任务跑完、报错或等你确认时，推到飞书、钉钉、手机或播放自定义铃声。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:settings", "sessions:read", "metrics:read", "storage", "storage:blob", "credentials:notifier-channels", "net:https", "commands"},
		Category:       "automation",
		EntryHint:      "右侧面板「消息推送」",
	},
	{
		ID:             "kimicode-plus.diagnostics",
		Name:           "MCP 与报错排查",
		Version:        "1.0.3",
		APIVersion:     2,
		Description:    "一键检查外部工具是否连得上，把反复重试的一堆报错归成最早的真实原因。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "sessions:read", "sessions:history", "mcp:probe", "storage", "commands"},
		Category:       "diagnostics",
		EntryHint:      "右侧面板「报错排查」",
	},
	{
		ID:             "kimicode-plus.pet",
		Name:           "桌面宠物",
		Version:        "1.0.6",
		APIVersion:     2,
		Description:    "窗口里养一只会动的小像素宠，支持导入自定义形象，有审批时举牌提醒。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:floating", "ui:entry", "ui:right-panel", "sessions:read", "storage", "storage:blob", "commands"},
		Category:       "appearance",
		EntryHint:      "窗口右下角 / 右侧面板",
	},
	{
		ID:             "kimicode-plus.pass",
		Name:           "临时免确认",
		Version:        "1.0.4",
		APIVersion:     2,
		Description:    "在当前会话和目录内限时放行已选的只读操作，随时撤销。测试与构建仍需确认。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:composer-toolbar", "sessions:read", "sessions:approve", "storage", "commands"},
		Category:       "workflow",
		EntryHint:      "输入框工具栏「免确认」",
	},
	{
		ID:             "kimicode-plus.profiles",
		Name:           "项目配置方案",
		Version:        "1.0.3",
		APIVersion:     2,
		Description:    "按不同项目文件夹记住各自常用的模型和权限，切项目时一键套用。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:floating", "config:read", "config:write", "config:agent:write", "models:read", "sessions:read", "storage", "commands"},
		Category:       "core",
		EntryHint:      "右侧面板「项目配置方案」",
	},
	{
		ID:             "kimicode-plus.tweaks",
		Name:           "外观与皮肤",
		Version:        "2.0.5",
		APIVersion:     2,
		Description:    "一键切换内置轻量配色模板与高度自定义主题款式，支持一图自动取色生皮、壁纸毛玻璃、字体与宽屏微调、受检自定义 CSS 及皮肤包导入导出，停用立即还原官方原样。",
		MinCoreVersion: "0.2.23",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:settings", "ui:entry", "ui:right-panel", "ui:floating", "sessions:read", "storage", "storage:blob", "commands"},
		Category:       "appearance",
		EntryHint:      "右侧面板「外观与皮肤」 / 扩展设置",
	},
	{
		ID:             "kimicode-plus.worktree",
		Name:           "分支冲突提醒",
		Version:        "1.0.2",
		APIVersion:     2,
		Description:    "多开对话改代码时，自动检查哪些分支改了同一个文件，提前提醒避免覆盖。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "workspace:read", "sessions:read", "storage", "commands"},
		Category:       "diagnostics",
		EntryHint:      "右侧面板「分支冲突」",
	},
	{
		ID:             "kimicode-plus.snippets",
		Name:           "提示词与收藏",
		Version:        "1.0.3",
		APIVersion:     2,
		Description:    "输入框一键插入常用提示词，收藏好回答，还能自动打码导出分享图。",
		MinCoreVersion: "0.2.15",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:entry", "ui:right-panel", "ui:composer-toolbar", "sessions:read", "sessions:history", "storage", "commands"},
		Category:       "workflow",
		EntryHint:      "输入框工具栏「提示词」",
		Recommended:    true,
	},
	{
		ID:             "kimicode-plus.browser-ext",
		Name:           "浏览器扩展桥接",
		Version:        "1.0.0",
		APIVersion:     2,
		Description:    "把 Kimi Code 已配置的全部模型接入 Chrome / Edge 的 Kimi 官方浏览器扩展，支持网页划词替换，并与 KimiWork + 零冲突共存。",
		MinCoreVersion: "0.2.30",
		HostVersions:   []string{"1.*"},
		Capabilities:   []string{"ui:settings", "ui:settings-slot", "extbridge:manage", "commands"},
		Category:       "workflow",
		EntryHint:      "设置 → 通用 / 扩展插件",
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

// v0215HistoricDigests pins every v0.2.15 release digest to its plugin version.
var v0215HistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.accounts":     {"1.1.0", "1131df902e18e31bfea060729499db82104bc3dc1b36c4c650605c20459acdab"},
	"kimicode-plus.agent-config": {"1.0.0", "04ac40982c88c1d634e6cd6ad740700fb12e74a9dffebcd091912641355d0ec9"},
	"kimicode-plus.cache-guard":  {"1.0.0", "d2345faa72f0475944ef411db0528221479f5da6a29df62bac312b77e149fad8"},
	"kimicode-plus.cockpit":      {"1.0.0", "4394e8295f930bb5cf8a816b1800607143d083f06994f8fab5c79dedae55a174"},
	"kimicode-plus.diagnostics":  {"1.0.0", "c3d110b3e0c693db21bd129c7beb5b3759c088717bb186a1626e73d5c0c00cdf"},
	"kimicode-plus.guard":        {"1.0.0", "703319bcd3d4d8598e111a2ed74829b1b6a7baaede131d8946c68fdf82d6eb83"},
	"kimicode-plus.kct":          {"1.0.10", "83943144cc7a396ff0dde05ca0606e5412cfa47a97eaf2645fe000538d506e04"},
	"kimicode-plus.ledger":       {"1.0.0", "a5df32a91f6fb6491fbba252809e5ceff411cbe89fd5a8ff83d254ba9b264241"},
	"kimicode-plus.model-config": {"1.0.0", "9a2f5b900d892d9cbb26c40b6b3f0c24a55ef143859f3a2344c321639a6bf8d3"},
	"kimicode-plus.monitor":      {"1.1.4", "9ac347ab422b613699b30e1b21d8dc8cecb0bd172bffca7294b645b0c08c68eb"},
	"kimicode-plus.notifier":     {"1.1.0", "8af635eab586528cd8f48e6f6bcf262457ce4a5a6e14f32b6b2e37c3517763ba"},
	"kimicode-plus.pass":         {"1.0.0", "6bb627b21c7cf80d8a3252ffb85f67fb0a830351b231bfa3bb461b48960a1ccb"},
	"kimicode-plus.pet":          {"1.0.0", "491c453bc11b247a57ebcf9f135597743a27827766f78836e757eac30135962d"},
	"kimicode-plus.planner":      {"1.0.9", "7783530f28606c40e50f222b2082e6f904ce688c4bb2a9e8824f002a5c07c0b1"},
	"kimicode-plus.profiles":     {"1.0.0", "7af1eb3adee9922a4f4b18c95f48957a7ad89d7fdc8be9674e3f3c06b194249a"},
	"kimicode-plus.relay":        {"1.0.0", "171d2f32b2f0cc312fcd3235afb31b019ad62ac1b9907cf93374795dc9b2eddd"},
	"kimicode-plus.scheduler":    {"1.1.2", "669d3d37293b5ccbe6085a6b287d63aaa81f285a0cafa88205c6f6d4dd0da4ab"},
	"kimicode-plus.snippets":     {"1.0.0", "9e639b669bb017acfc45cbc123badbaea5a7ba82dc0b7a52e36cf128208755b8"},
	"kimicode-plus.tweaks":       {"1.0.0", "873d8bc0098b265716b77ade6e081e8f9d6dc20fe868cefe6dbe8e23ffd6c77e"},
	"kimicode-plus.worktree":     {"1.0.0", "163922680d9b6ece6e2a53693611cbb600a511109c857fbc23e606af08dee0c6"},
}

// v0216HistoricDigests pins plugin builds shipped in v0.2.16 before independent updates.
var v0216HistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.agent-config": {"1.0.1", "601e1a679482f507db80175c81486399d898b920c922c651edf4367f20dd8346"},
	"kimicode-plus.cache-guard":  {"1.0.1", "1badeb23af1f5315a43295db14191d5d3e6ebbdb4107a275202dd5c8f88c678e"},
	"kimicode-plus.cockpit":      {"1.0.1", "80add791f3a19082eda91931670dfc5dd968d866dc4ec2cfeb52c9ea888466a2"},
	"kimicode-plus.diagnostics":  {"1.0.1", "3511c62623f8b3e1d3b184e30a38c08cdee01820758955049f641d9fd005363e"},
	"kimicode-plus.guard":        {"1.0.1", "7e5a49ea03d6473df2795d554ee8cb48c3d3e14d12171fa7adf3206cb212d53b"},
	"kimicode-plus.ledger":       {"1.0.1", "b7813cb572a88d9772a1563d9813629239bb902759d71684cb0b966dccf0a403"},
	"kimicode-plus.model-config": {"1.0.1", "39e7e727a55a7b26a523a341e19f0549933d500bf3b8acfe8a8d28284e9cc4bb"},
	"kimicode-plus.notifier":     {"1.1.1", "5bb2a7a3b798be91b55022a1395f2d4bc93dd65c7b7ea9dba87c3d5197f66313"},
	"kimicode-plus.pass":         {"1.0.1", "afc759953b4ee5dd98f60fc3472e903b368bf408f0d54ea049202b71b57b2933"},
	"kimicode-plus.pet":          {"1.0.1", "183f4afe2a6ff48426413f873c595ed108ce88312ac2ad211dd3b137c2195933"},
	"kimicode-plus.planner":      {"1.0.10", "4a805ab91e97187cc6c14c90f1247650c2bd5416a5614c488ec30b3076e6436b"},
	"kimicode-plus.profiles":     {"1.0.1", "fee5b0b03f5f59199778125e25e6364ce3c8c64750d7640d7f9b5c1433329505"},
	"kimicode-plus.relay":        {"1.0.1", "96d7efcf485f3e98279aacb1e79cc6c77c026a4fe73470176153ed03f0bca150"},
	"kimicode-plus.snippets":     {"1.0.1", "7b469dae5cb87262d34383130d2c39a12b6a9c5fd860b034c98acf5ac6c94639"},
}

var v0216UpdateHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.cockpit": {"1.0.2", "7e1d754f86cd02f51802830f9880deec7059f6d1552a160dd1d29d525ee4f8a6"},
	"kimicode-plus.guard":   {"1.0.2", "bc196c08e0e93e1bef200662f92f80b037de747fea9efc69364b426e023ad23c"},
}

var v0218HistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.cockpit": {"1.0.3", "0af67dca3704921c393024dd1d51508a414080fe8408106afb4f5d348eeb87ff"},
	"kimicode-plus.guard":   {"1.0.3", "dfa19b7dbbe0e05f2530e0f0a4e72b45a40e5469008931a553dbfa761b5cfc22"},
	"kimicode-plus.ledger":  {"1.0.2", "f26584a4efd5226c1b9c71a1efe1741766bfaa8af6c7b0e9ac0c89f3a0debf3e"},
	"kimicode-plus.pet":     {"1.0.2", "ae7e68387efb210d189a8cc9c616ab575ed8ceba0d6fedabda545ede2773d097"},
	"kimicode-plus.tweaks":  {"1.0.1", "0a356aae64358e91fc2550f63f199ab4c62f884a96e6326114b70d2320c6a2c7"},
}

var v0219UpdateHistoricDigests = map[string][]struct{ version, digest string }{
	"kimicode-plus.cockpit": {
		{"1.0.6", "54ff16dfb5796ce1c3a8ab6215b2e7915e42e42478eb1f46cf082a523d5a2306"},
	},
	"kimicode-plus.monitor": {
		{"1.1.6", "5997c0e6c149b78aab75e1d55ec500abae08a989801bb0318385b3264972833c"},
	},
	"kimicode-plus.pet": {
		{"1.0.3", "bc3c91dae4d230a4a03925e7490a352fa53a3dfed0a7f120a0edbec38a698a2c"},
		{"1.0.4", "6003776ede577cfa70a91af527ba7135cfe34c7615db8bb1a93b835144a1b33c"},
	},
	"kimicode-plus.relay": {
		{"1.0.3", "5d8dd181dc4d31cfa3888d6a68983157beffadd4d59e54549b281efcc92f2c97"},
	},
	"kimicode-plus.tweaks": {
		{"1.0.3", "bcf13bca7680d6632c349222950655df90d6c5fe81ca67fbd43703275648899e"},
		{"2.0.0", "480ba457d474dcbf429feddfc2f091420f69b21f778a29d805734a7763ccb3ac"},
		{"2.0.1", "7a474fe802c593c4beb8cc5cd6f32c5566cbaa20b3c38ddb08a05b7166246963"},
	},
}

var v0220Wave1AHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.cockpit":  {"1.0.4", "e3ede7f37204f371e0468a5c29c4ea277b6165fbe7c6a7333e7a9c2e75b8af50"},
	"kimicode-plus.guard":    {"1.0.4", "dd4cefad94260a8625f87741d1b24946ab703797dd5d4d07471b9b3e0b3ead30"},
	"kimicode-plus.ledger":   {"1.0.3", "7c02ce623aabbe86bd9495aa261bbb481025f640b1165bd3e4bea5e0931f7fbe"},
	"kimicode-plus.relay":    {"1.0.2", "8a40452cda64470bb691d17d1b229d5e8df2ddef6541f798b2c61bd5684e8e78"},
	"kimicode-plus.snippets": {"1.0.2", "baf7fdd6168a97ecd36b29298dbcc2ee95b2b1c86f2e0734952d62a569fba5ef"},
}

var v0220Wave1BHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.accounts":     {"1.1.1", "f8f422518d0a254de7769423fd186506cf4696b81d39f62e2d01bbfccaf5d32e"},
	"kimicode-plus.agent-config": {"1.0.2", "e0635655ad4b3d11eb83197a8af6b84e5bf3efa1d819be926cd68a289db75e4f"},
	"kimicode-plus.cache-guard":  {"1.0.2", "d1eb443b1ff46ba371dd5682fabca371898b80f2d435dcc3573967011a6529dc"},
	"kimicode-plus.model-config": {"1.0.2", "754fcb8288f50ae583df29462311c1f1a6c0009657ef48181f3f89a0e1af2dcb"},
	"kimicode-plus.planner":      {"1.0.11", "de9b3b2a523cc2683c3ec4091112479f2bfce72e3ff271b62e8755d0803d041e"},
	"kimicode-plus.profiles":     {"1.0.2", "8684f172096fa70ab65e8551f4f16fd099969e87a455f5ff1988fda36d5d7a35"},
}

var v0220Wave2To4HistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.cockpit":     {"1.0.5", "34548783703acd4aaeb4ef7d836df815ea1d41e1bfc2294fed00b9bb0c1ddd1b"},
	"kimicode-plus.diagnostics": {"1.0.2", "c1a6b7132c4100bad6d4de54986eb436126ad75f45d907e503998b9593b69484"},
	"kimicode-plus.kct":         {"1.0.11", "74899409f9094f6d1391bc702373d06c10042c0c5d528be58618e3bbbf994180"},
	"kimicode-plus.monitor":     {"1.1.5", "e19f58467d22e42034ad562ff74bba2417e917c668ab640a996d4cbedec504ac"},
	"kimicode-plus.notifier":    {"1.1.2", "bd216015d4aebe128cc8adbf2d47b1cb2b70ee0d4458fce154a247dd2647c01d"},
	"kimicode-plus.pass":        {"1.0.2", "312f2cad273dda5270eadcd7f76db6c0dd5bb3ac5ecc542f038fba49988b7bd3"},
	"kimicode-plus.pet":         {"1.0.5", "705be00109e8c03f560962ac9d156812b38a34969a58cf777bffcaa0fd209d93"},
	"kimicode-plus.scheduler":   {"1.1.3", "3935696a636f08bdab0c66daf714ab37fcc26c784de5612ee193087ca4b1370d"},
	"kimicode-plus.tweaks":      {"1.0.2", "fa74dbbbc184166a40b1407e89e7dd875eebdfd2ac2ff621ba24a46cd7bd9705"},
	"kimicode-plus.worktree":    {"1.0.1", "688cb95221d8f466aa61a0ac34a642b2e36ecec0e047c0e1bfcd524bdfd15d73"},
}

// v0222UpdateHistoricDigests pins plugin builds superseded by the v0.2.23-era
// official plugin updates. Tweaks 2.0.3 (M8 final tip 37adc69) and Monitor
// 1.1.8 (M9 merged at 0673757) both move the sidebar tidy layer onto the host
// shared buses and require the matching core release.
var v0222UpdateHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.monitor": {"1.1.7", "19a7bdec12f2867ea750aa72b51e2f1dcd84ecffbee8c59622633816f97814d8"},
	"kimicode-plus.tweaks":  {"2.0.2", "1fe33e5d5c5a34ce1ed72a1561ecdcad9cbc139bab667b3d9f2bf791234033c8"},
}

var v0223UpdateHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.tweaks": {"2.0.3", "647e99abe554bab220e3dfaf5fc46de1a7ac90edeb79a532fc3018002ace6409"},
}

var v0224UpdateHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.accounts":    {"1.1.2", "8a05626d621a01960011a99647ed6fedc6d56896d335eea16683c4e1fa91ece9"},
	"kimicode-plus.cache-guard": {"1.0.3", "f61179f84e5ce0f4df692552b2ff6fae764ee9ed7ef130a43d76f1733187d64a"},
	"kimicode-plus.cockpit":     {"1.0.7", "cf86bc3047fec956cd0c8355acae4c732219944adcd1bedc0fe604928c3a9dee"},
	"kimicode-plus.monitor":     {"1.1.8", "2be6f07ea12556ac48856b1023aa2ddf3744d905727ae3224c3fc860faa06ebc"},
	"kimicode-plus.notifier":    {"1.1.3", "d20a6102b14b0228ce584dedcdb25a22bc6b446a697a5b4ba65052e5bc53cf50"},
	"kimicode-plus.pass":        {"1.0.3", "82538c8b3f7edc54b0c474e64a2de2bb2921dfb4217d704a31bb5ebcad3a8899"},
	"kimicode-plus.planner":     {"1.0.12", "137e5a893a2b5fadc747d26350bc97b0eae302d71e3ff754c85c99717d5005cf"},
	"kimicode-plus.relay":       {"1.0.4", "46dcc70e15854796fcbfcb314f7d659218e225c2ae949592603436e04df9bee1"},
}

var v0225UpdateHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.accounts":    {"1.1.3", "b60491a4ff115118aa8d61a0904f007d19b98137fad23442abbe4317497bcd0d"},
	"kimicode-plus.cache-guard": {"1.0.4", "790bda70de4a8332d05227b6636ead35ae8d0753a8dcc67989441bd50637bc36"},
}

var v0226UpdateHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.cache-guard": {"1.0.5", "dd4d0dca7aeee97bd45f78f2de640bf24185aaa9a40bc61a7251c57e44f07ee2"},
}

var v0227UpdateHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.cockpit": {"1.0.8", "809cd5a8c2fa82bf5cf25536261531ea85dcfa60ead5ca94810f26880f85f224"},
	"kimicode-plus.tweaks":  {"2.0.4", "e5a9c2d39566c6852ff2f934671b2d3159aa9128fd0734b52c7adab4d3b3c74c"},
}

var v0229UpdateHistoricDigests = map[string]struct{ version, digest string }{
	"kimicode-plus.monitor": {"1.1.9", "944a5b965496db67d25f649f219d043c13bdea2fadeebf3258c6aa57074b87b6"},
}

// CurrentOfficialDigests holds the canonical content digest of each official plugin.
var CurrentOfficialDigests = map[string]string{
	"kimicode-plus.accounts":     "b56877a9a1aa9ca634d84cbdc1b41df4b3d7e8ac7ad3cab9b4211b8b795e4736",
	"kimicode-plus.agent-config": "177f464aa1eadf10d9c58d86a5e5e978e153579946d7d4082bf2af43aeb08266",
	"kimicode-plus.browser-ext":  "eb2926729e45d2fc1d3d4c5f194b250c749e5fcec78f2968a81c262dfa9d0ecf",
	"kimicode-plus.cache-guard":  "0679ea6ce2f1b1fc65c8d6229ffdbdd20b13ebcede6ad08700388c855ba54a54",
	"kimicode-plus.cockpit":      "1af6b1081b37af1acb76c965b74b8cfb56f37beccd1504a0553371b69ed9ee3b",
	"kimicode-plus.diagnostics":  "875f27a0295f075439770fc3f935670228e129bf681795fbb70e766adcb2a7ae",
	"kimicode-plus.guard":        "0ade379062ff96146cc3f9273251794ad384ba2e105a0e6110858d090a89abc4",
	"kimicode-plus.kct":          "d82e37ff1a16f8be38a6bc94f488dbdd162ddc433ec3cb247670e6a616f6d611",
	"kimicode-plus.ledger":       "b438abb2427c78933a8348706f8bbdc9521c32e3ca8fc1257d247ce801942b5d",
	"kimicode-plus.model-config": "c74889ff7b247ba68616f59df72819568740b22857ec5cb607c79ead76c0a779",
	"kimicode-plus.monitor":      "5670d4ca79a26c2d4f754c844146b006f8b1cdaf427daac03a4e66b3b3f0e09d",
	"kimicode-plus.notifier":     "a810afea1e413ec12ced5af6159de3d9fe7bb77e00a8b289df9be50cad6edc7a",
	"kimicode-plus.pass":         "42b2c794c3e8771052b171d3e3afa624cab6a914c250dca43527a5d0ff77a28c",
	"kimicode-plus.pet":          "755b061c43fb0914af610790e904f0d6fd9b68e881ad9e576087242c65e58c8d",
	"kimicode-plus.planner":      "46f8f3de86f59a84b31f283910395a336b5147c3ed88e9a953e24e1fc39f4798",
	"kimicode-plus.profiles":     "06869b95b2e685752b33766b37c511051238d0ddd46fa1d632521bfc3aa74c2f",
	"kimicode-plus.relay":        "f219b1f1943fe029b5e8bb83ff477ecb539a64b88738b875684585ba5e0dbfbc",
	"kimicode-plus.scheduler":    "8864757ccf134e5994fa857b12086564faef8a047825ffbcb2c09a2481c19fcc",
	"kimicode-plus.snippets":     "2fd283600912efbdd2c1707a0efdb12614638d6762e77822ea900f4c445a20a0",
	"kimicode-plus.tweaks":       "ad84e18d3c16ab0c7965c39e75fef44b23414ed1358a2eb323ff7f44feb0886b",
	"kimicode-plus.worktree":     "f85b26cbc52be0fc32e8e57d994319f1abefc74e60ac5659f1aaa7dbefb1a1af",
}

// OfficialDigestSets returns the build-time allowlist of official plugin
// content, as plugin id → {historic version → digests, current version →
// digest}. A historic digest only blesses an install whose manifest still
// claims the version that shipped it, so the manager can pin digests to
// versions without re-deriving them here.
func OfficialDigestSets() (map[string]map[string][]string, error) {
	out := make(map[string]map[string][]string, len(officialCatalog))
	for _, item := range officialCatalog {
		id := item.ID
		versions := map[string][]string{item.Version: {CurrentOfficialDigests[id]}}
		if previous, ok := v0216HistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0218HistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		for _, previous := range v0219UpdateHistoricDigests[id] {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0220Wave1AHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0220Wave1BHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0220Wave2To4HistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0222UpdateHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0223UpdateHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0224UpdateHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0225UpdateHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0226UpdateHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0227UpdateHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0229UpdateHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0216UpdateHistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if previous, ok := v0215HistoricDigests[id]; ok {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		if version, ok := officialV0214Versions[id]; ok {
			versions[version] = append(versions[version], v0214HistoricDigests[id]...)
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

// skippedPluginDir excludes the hello template, the shared build
// implementation, standalone source trees and dot directories from packaged
// releases.
func skippedPluginDir(name string) bool {
	return strings.HasPrefix(name, ".") || name == "example-hello" || name == "build" || strings.HasSuffix(name, "-src")
}

// LoadDiskPlugins scans dir for official plugin directories (a directory that
// contains a plugin.json). The template, the shared build implementation and
// the build-source directories are skipped.
// Every entry in a plugin directory must be a regular file or directory.
func LoadDiskPlugins(dir string) (map[string]map[string][]byte, error) {
	return loadDiskPlugins(dir, nil)
}

func LoadDiskPluginsWithNotes(dir string) (map[string]map[string][]byte, map[string]string, error) {
	notes := map[string]string{}
	files, err := loadDiskPlugins(dir, notes)
	return files, notes, err
}

func loadDiskPlugins(dir string, notes map[string]string) (map[string]map[string][]byte, error) {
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
		var releaseNotes string
		var notesOut *string
		if notes != nil {
			notesOut = &releaseNotes
		}
		files, err := readPlainPluginTree(pkgRoot, name, info, notesOut)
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
		if notes != nil {
			notes[header.ID] = releaseNotes
		}
	}
	return out, nil
}

// readPlainPluginTree validates and reads a plugin directory in a single pass
// under confined per-directory os.Root handles, verifying each opened directory
// and file against Lstat via os.SameFile and addressing every child strictly by
// its direct name inside its pinned parent os.Root so no parent-path swap or
// check-then-read TOCTOU window can succeed.
func readPlainPluginTree(root *os.Root, label string, expectedRootInfo os.FileInfo, releaseNotes *string) (map[string][]byte, error) {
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
			isNotes := releaseNotes != nil && relPath == "RELEASE_NOTES.md"
			if !isNotes && !pluginpackage.IsRuntimeFile(relPath) {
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
			if isNotes {
				*releaseNotes = strings.TrimSpace(string(data))
			} else {
				files[relPath] = data
			}
		}
		return nil
	}
	if err := walkRoot(".", root, expectedRootInfo); err != nil {
		return nil, err
	}
	return files, nil
}

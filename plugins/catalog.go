package plugins

import (
	"embed"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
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

// Only manifest metadata is embedded for on-demand entries. The explicit list
// keeps local development packages out of releases. Runtime files and the four
// defaults remain in bundledFS, and trusted digests are pinned independently.
//
//go:embed accounts/plugin.json browser-ext/plugin.json cache-guard/plugin.json cockpit/plugin.json
//go:embed diagnostics/plugin.json guard/plugin.json ledger/plugin.json notifier/plugin.json
//go:embed agent-config/plugin.json pass/plugin.json pet/plugin.json planner/plugin.json profiles/plugin.json
//go:embed relay/plugin.json scheduler/plugin.json snippets/plugin.json tweaks/plugin.json
//go:embed worktree/plugin.json
var catalogFS embed.FS

func catalogEntry(dir, category, hint string, recommended bool) OfficialCatalogEntry {
	name := dir + "/plugin.json"
	raw, err := bundledFS.ReadFile(name)
	bundled := err == nil
	if !bundled {
		raw, err = catalogFS.ReadFile(name)
	}
	var entry OfficialCatalogEntry
	if err != nil || json.Unmarshal(raw, &entry) != nil || entry.ID != "kimicode-plus."+dir {
		// A malformed build must fail catalog parity and signing. Do not grant
		// privileges based on a mismatched manifest or read mutable disk files.
		return OfficialCatalogEntry{}
	}
	entry.Category, entry.EntryHint = category, hint
	entry.DefaultInstalled, entry.Recommended = bundled, recommended
	return entry
}

var officialCatalog = []OfficialCatalogEntry{
	catalogEntry("monitor", "core", "左侧栏底部额度看板", true),
	catalogEntry("planner", "workflow", "右侧面板「方案规划」", true),
	catalogEntry("scheduler", "automation", "左侧栏「定时任务」", true),
	catalogEntry("kct", "workflow", "回复里的「思考过程」块", true),
	catalogEntry("accounts", "core", "设置 → 账户 / 头像菜单", true),
	catalogEntry("agent-config", "core", "设置 → 智能体与会话", true),
	catalogEntry("cache-guard", "core", "右侧面板「缓存保活」", true),
	catalogEntry("model-config", "core", "设置 → 模型供应商", true),
	catalogEntry("cockpit", "automation", "左侧栏「任务总览」", true),
	catalogEntry("guard", "diagnostics", "右侧面板「防卡死提醒」", true),
	catalogEntry("relay", "automation", "左侧栏「任务接力」", false),
	catalogEntry("ledger", "diagnostics", "右侧面板「实测核对」", true),
	catalogEntry("notifier", "automation", "右侧面板「消息推送」", false),
	catalogEntry("diagnostics", "diagnostics", "右侧面板「报错排查」", false),
	catalogEntry("pet", "appearance", "窗口右下角 / 右侧面板", false),
	catalogEntry("pass", "workflow", "输入框工具栏「免确认」", false),
	catalogEntry("profiles", "core", "右侧面板「项目配置方案」", false),
	catalogEntry("tweaks", "appearance", "右侧面板「外观与皮肤」 / 扩展设置", false),
	catalogEntry("context-images", "appearance", "工具行或折叠组右侧缩略图", false),
	catalogEntry("worktree", "diagnostics", "右侧面板「分支冲突」", false),
	catalogEntry("snippets", "workflow", "输入框工具栏「提示词」", true),
	catalogEntry("browser-ext", "workflow", "设置 → 通用 / 扩展插件", false),
}

// OfficialCatalog returns the lightweight built-in guidance for every official
// plugin. The list is compiled in, so it is available offline and before the
// first signed-catalog check; it never carries archives or digests, which only
// the signed catalog can vouch for.
func OfficialCatalog() []OfficialCatalogEntry {
	out := slices.Clone(officialCatalog)
	for i := range out {
		out[i].Capabilities = slices.Clone(out[i].Capabilities)
		out[i].HostVersions = slices.Clone(out[i].HostVersions)
	}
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
		if item.ID == "" || official[item.ID] || CurrentOfficialDigests[item.ID] == "" {
			return fmt.Errorf("invalid or duplicate official catalog entry %q", item.ID)
		}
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

// Keep one version-pinned history per plugin. When a package changes, move
// its previous version and digest here. Never accept a hash for another version.
var historicalDigests = map[string][]struct{ version, digest string }{
	"kimicode-plus.context-images": {
		{"1.0.5", "cfe8abfef37a730196e1e20a1f868346fa7e05795d98132504ce88c3adabe1f7"},
	},
	"kimicode-plus.accounts": {
		{"1.1.0", "1131df902e18e31bfea060729499db82104bc3dc1b36c4c650605c20459acdab"},
		{"1.1.1", "f8f422518d0a254de7769423fd186506cf4696b81d39f62e2d01bbfccaf5d32e"},
		{"1.1.2", "8a05626d621a01960011a99647ed6fedc6d56896d335eea16683c4e1fa91ece9"},
		{"1.1.3", "b60491a4ff115118aa8d61a0904f007d19b98137fad23442abbe4317497bcd0d"},
		{"1.1.4", "b56877a9a1aa9ca634d84cbdc1b41df4b3d7e8ac7ad3cab9b4211b8b795e4736"},
		{"1.1.5", "fffa18baa81dc36a5936dbcc4a5eae419a711aabfca8fc16972b021694ca98ff"},
		{"1.1.6", "91b72c18641bd64e0c8fc16db5a1dd05d0d0b44105ff064689665080aec2fbac"},
	},
	"kimicode-plus.agent-config": {
		{"1.0.0", "04ac40982c88c1d634e6cd6ad740700fb12e74a9dffebcd091912641355d0ec9"},
		{"1.0.1", "601e1a679482f507db80175c81486399d898b920c922c651edf4367f20dd8346"},
		{"1.0.2", "e0635655ad4b3d11eb83197a8af6b84e5bf3efa1d819be926cd68a289db75e4f"},
		{"1.0.3", "177f464aa1eadf10d9c58d86a5e5e978e153579946d7d4082bf2af43aeb08266"},
		{"1.0.4", "0b1c3d00d63699693b0aafd1822c37db6021cb5b6a8005fea1af29a5223dfa43"},
		{"1.0.5", "5682adfe7197a6b50b6477662fad210af1f30ff48c6938a4db8b8ca8470352b1"},
	},
	"kimicode-plus.browser-ext": {
		{"1.0.0", "eb2926729e45d2fc1d3d4c5f194b250c749e5fcec78f2968a81c262dfa9d0ecf"},
		{"1.0.1", "8cd1e5a1522ea819e59ca0d6aeb8cdea7cda1f715e67fc6e1ed3148d25b0400b"},
		{"1.0.2", "f326fb787a5813757961afde574428da3fd0a33f797b9fb92525907997cd6110"},
	},
	"kimicode-plus.cache-guard": {
		{"1.0.0", "d2345faa72f0475944ef411db0528221479f5da6a29df62bac312b77e149fad8"},
		{"1.0.1", "1badeb23af1f5315a43295db14191d5d3e6ebbdb4107a275202dd5c8f88c678e"},
		{"1.0.2", "d1eb443b1ff46ba371dd5682fabca371898b80f2d435dcc3573967011a6529dc"},
		{"1.0.3", "f61179f84e5ce0f4df692552b2ff6fae764ee9ed7ef130a43d76f1733187d64a"},
		{"1.0.4", "790bda70de4a8332d05227b6636ead35ae8d0753a8dcc67989441bd50637bc36"},
		{"1.0.5", "dd4d0dca7aeee97bd45f78f2de640bf24185aaa9a40bc61a7251c57e44f07ee2"},
		{"1.0.6", "0679ea6ce2f1b1fc65c8d6229ffdbdd20b13ebcede6ad08700388c855ba54a54"},
		{"1.0.7", "55864d4db4fc3b803bab70b5570d61976e298daff44fa28db0fc342368bfe9cd"},
		{"1.0.8", "98b7bdcfe5135c39878fc1373b6fa877b30fe35753765654c6ce10e300596cb0"},
		{"1.0.9", "e04e4a317e2fa5ded5c11fa732e61ee90e1107e7c06bba2a7f1bf7af48d26af3"},
	},
	"kimicode-plus.cockpit": {
		{"1.0.0", "4394e8295f930bb5cf8a816b1800607143d083f06994f8fab5c79dedae55a174"},
		{"1.0.1", "80add791f3a19082eda91931670dfc5dd968d866dc4ec2cfeb52c9ea888466a2"},
		{"1.0.2", "7e1d754f86cd02f51802830f9880deec7059f6d1552a160dd1d29d525ee4f8a6"},
		{"1.0.3", "0af67dca3704921c393024dd1d51508a414080fe8408106afb4f5d348eeb87ff"},
		{"1.0.4", "e3ede7f37204f371e0468a5c29c4ea277b6165fbe7c6a7333e7a9c2e75b8af50"},
		{"1.0.5", "34548783703acd4aaeb4ef7d836df815ea1d41e1bfc2294fed00b9bb0c1ddd1b"},
		{"1.0.6", "54ff16dfb5796ce1c3a8ab6215b2e7915e42e42478eb1f46cf082a523d5a2306"},
		{"1.0.7", "cf86bc3047fec956cd0c8355acae4c732219944adcd1bedc0fe604928c3a9dee"},
		{"1.0.8", "809cd5a8c2fa82bf5cf25536261531ea85dcfa60ead5ca94810f26880f85f224"},
		{"1.0.9", "1af6b1081b37af1acb76c965b74b8cfb56f37beccd1504a0553371b69ed9ee3b"},
		{"1.0.10", "4a038b5e711917d80736542755160a8b11e980871ce4a63f82d122d38099605f"},
		{"1.0.11", "0601d7ae0228eaa700bfae6b86193a322b385fa644c9aa34244ddc9642a2f224"},
		{"1.0.12", "04db08db2989d427ce45ab155e6643924378a10cc940eb43d4528e00b0bb90b5"},
	},
	"kimicode-plus.diagnostics": {
		{"1.0.0", "c3d110b3e0c693db21bd129c7beb5b3759c088717bb186a1626e73d5c0c00cdf"},
		{"1.0.1", "3511c62623f8b3e1d3b184e30a38c08cdee01820758955049f641d9fd005363e"},
		{"1.0.2", "c1a6b7132c4100bad6d4de54986eb436126ad75f45d907e503998b9593b69484"},
		{"1.0.3", "875f27a0295f075439770fc3f935670228e129bf681795fbb70e766adcb2a7ae"},
		{"1.0.4", "f85050a6f4a913bbe1aa8b10e10d36bef45d3b51a9408bc0a7cbf604e99944f7"},
	},
	"kimicode-plus.guard": {
		{"1.0.0", "703319bcd3d4d8598e111a2ed74829b1b6a7baaede131d8946c68fdf82d6eb83"},
		{"1.0.1", "7e5a49ea03d6473df2795d554ee8cb48c3d3e14d12171fa7adf3206cb212d53b"},
		{"1.0.2", "bc196c08e0e93e1bef200662f92f80b037de747fea9efc69364b426e023ad23c"},
		{"1.0.3", "dfa19b7dbbe0e05f2530e0f0a4e72b45a40e5469008931a553dbfa761b5cfc22"},
		{"1.0.4", "dd4cefad94260a8625f87741d1b24946ab703797dd5d4d07471b9b3e0b3ead30"},
		{"1.0.5", "0ade379062ff96146cc3f9273251794ad384ba2e105a0e6110858d090a89abc4"},
		{"1.0.6", "4f15328c8443c781bd26987400718f253482d7dc2085c1a7c6977680224b199a"},
	},
	"kimicode-plus.kct": {
		{"1.0.10", "83943144cc7a396ff0dde05ca0606e5412cfa47a97eaf2645fe000538d506e04"},
		{"1.0.11", "74899409f9094f6d1391bc702373d06c10042c0c5d528be58618e3bbbf994180"},
		{"1.0.9", "3c33388443bf0c3cc38a64c15b16c08a0cbbf31ab138314c90a89c90f93e3f96"},
		{"1.0.12", "d82e37ff1a16f8be38a6bc94f488dbdd162ddc433ec3cb247670e6a616f6d611"},
	},
	"kimicode-plus.ledger": {
		{"1.0.0", "a5df32a91f6fb6491fbba252809e5ceff411cbe89fd5a8ff83d254ba9b264241"},
		{"1.0.1", "b7813cb572a88d9772a1563d9813629239bb902759d71684cb0b966dccf0a403"},
		{"1.0.2", "f26584a4efd5226c1b9c71a1efe1741766bfaa8af6c7b0e9ac0c89f3a0debf3e"},
		{"1.0.3", "7c02ce623aabbe86bd9495aa261bbb481025f640b1165bd3e4bea5e0931f7fbe"},
		{"1.0.4", "b438abb2427c78933a8348706f8bbdc9521c32e3ca8fc1257d247ce801942b5d"},
		{"1.0.5", "037d3b60d341a67a7aed37111181c76cb605273dfd9b0256ba6d95e79f13d3aa"},
	},
	"kimicode-plus.model-config": {
		{"1.0.0", "9a2f5b900d892d9cbb26c40b6b3f0c24a55ef143859f3a2344c321639a6bf8d3"},
		{"1.0.1", "39e7e727a55a7b26a523a341e19f0549933d500bf3b8acfe8a8d28284e9cc4bb"},
		{"1.0.2", "754fcb8288f50ae583df29462311c1f1a6c0009657ef48181f3f89a0e1af2dcb"},
		{"1.0.3", "c74889ff7b247ba68616f59df72819568740b22857ec5cb607c79ead76c0a779"},
		{"1.0.4", "b700deae810abe81c0a8472edafa68956a31609185a52d7bc337d41e8b6447a8"},
		{"1.0.5", "8ffe2a224effaee411347da5c5e50d461cd8351ad2c2b209adbbdef130d761c1"},
		{"1.0.6", "636bd48d59d865539d591566875dcb734e2b04329e8e92ddf5f9d4d9926cb188"},
		{"1.0.7", "a002728d2c4c498752534a87023af8382bca58e2ca7fc43f753d6b819e8f69fd"},
	},
	"kimicode-plus.monitor": {
		{"1.1.3", "70e185c64e601eae27fd8c1b884e56a31ba9a0f0badb1579639f40f182b5e75b"},
		{"1.1.4", "9ac347ab422b613699b30e1b21d8dc8cecb0bd172bffca7294b645b0c08c68eb"},
		{"1.1.5", "e19f58467d22e42034ad562ff74bba2417e917c668ab640a996d4cbedec504ac"},
		{"1.1.6", "5997c0e6c149b78aab75e1d55ec500abae08a989801bb0318385b3264972833c"},
		{"1.1.7", "19a7bdec12f2867ea750aa72b51e2f1dcd84ecffbee8c59622633816f97814d8"},
		{"1.1.8", "2be6f07ea12556ac48856b1023aa2ddf3744d905727ae3224c3fc860faa06ebc"},
		{"1.1.9", "944a5b965496db67d25f649f219d043c13bdea2fadeebf3258c6aa57074b87b6"},
		{"1.1.10", "5670d4ca79a26c2d4f754c844146b006f8b1cdaf427daac03a4e66b3b3f0e09d"},
		{"1.1.11", "a020e7bb732303dfb2ab97910dfa3c8fe1992440fe86d7e1f5d63517038b07af"},
	},
	"kimicode-plus.notifier": {
		{"1.1.0", "8af635eab586528cd8f48e6f6bcf262457ce4a5a6e14f32b6b2e37c3517763ba"},
		{"1.1.1", "5bb2a7a3b798be91b55022a1395f2d4bc93dd65c7b7ea9dba87c3d5197f66313"},
		{"1.1.2", "bd216015d4aebe128cc8adbf2d47b1cb2b70ee0d4458fce154a247dd2647c01d"},
		{"1.1.3", "d20a6102b14b0228ce584dedcdb25a22bc6b446a697a5b4ba65052e5bc53cf50"},
		{"1.1.4", "a810afea1e413ec12ced5af6159de3d9fe7bb77e00a8b289df9be50cad6edc7a"},
		{"1.1.5", "4c72a1394aa8bd23d7fede02c372dc0cf209279f8ddc55859cf94b7ed83983f1"},
	},
	"kimicode-plus.pass": {
		{"1.0.0", "6bb627b21c7cf80d8a3252ffb85f67fb0a830351b231bfa3bb461b48960a1ccb"},
		{"1.0.1", "afc759953b4ee5dd98f60fc3472e903b368bf408f0d54ea049202b71b57b2933"},
		{"1.0.2", "312f2cad273dda5270eadcd7f76db6c0dd5bb3ac5ecc542f038fba49988b7bd3"},
		{"1.0.3", "82538c8b3f7edc54b0c474e64a2de2bb2921dfb4217d704a31bb5ebcad3a8899"},
		{"1.0.4", "42b2c794c3e8771052b171d3e3afa624cab6a914c250dca43527a5d0ff77a28c"},
		{"1.0.5", "96f5ef901955b2ca9a4d48da142002e5a96f41f8d51537cc4b9f04b9e26c49b7"},
		{"1.0.6", "5db03d46494072eea089c66c6b336563c6d03cf7ba397749644c675e5b6b92c3"},
	},
	"kimicode-plus.pet": {
		{"1.0.0", "491c453bc11b247a57ebcf9f135597743a27827766f78836e757eac30135962d"},
		{"1.0.1", "183f4afe2a6ff48426413f873c595ed108ce88312ac2ad211dd3b137c2195933"},
		{"1.0.2", "ae7e68387efb210d189a8cc9c616ab575ed8ceba0d6fedabda545ede2773d097"},
		{"1.0.3", "bc3c91dae4d230a4a03925e7490a352fa53a3dfed0a7f120a0edbec38a698a2c"},
		{"1.0.4", "6003776ede577cfa70a91af527ba7135cfe34c7615db8bb1a93b835144a1b33c"},
		{"1.0.5", "705be00109e8c03f560962ac9d156812b38a34969a58cf777bffcaa0fd209d93"},
		{"1.0.6", "755b061c43fb0914af610790e904f0d6fd9b68e881ad9e576087242c65e58c8d"},
		{"1.0.7", "f634327a697aa3cb2bac1a3dfeb7b8fa65b1f3edb3eb90b2f094c7c337f650e9"},
	},
	"kimicode-plus.planner": {
		{"1.0.10", "4a805ab91e97187cc6c14c90f1247650c2bd5416a5614c488ec30b3076e6436b"},
		{"1.0.11", "de9b3b2a523cc2683c3ec4091112479f2bfce72e3ff271b62e8755d0803d041e"},
		{"1.0.12", "137e5a893a2b5fadc747d26350bc97b0eae302d71e3ff754c85c99717d5005cf"},
		{"1.0.8", "51a0e0a6733a77d6cb0fee1bb7b178ade5851c9e9ac72c2b164738abaa8e4056"},
		{"1.0.9", "7783530f28606c40e50f222b2082e6f904ce688c4bb2a9e8824f002a5c07c0b1"},
		{"1.0.13", "46f8f3de86f59a84b31f283910395a336b5147c3ed88e9a953e24e1fc39f4798"},
		{"1.0.14", "e246fb71aba21d4b4a6de8543c6371721df938fac9893a191b114d221bac08de"},
		{"1.0.15", "bbd5612e83f42679cbe3e4d39080f30e67fc86e1a6a683cdcca4cbd63061ff10"},
	},
	"kimicode-plus.profiles": {
		{"1.0.0", "7af1eb3adee9922a4f4b18c95f48957a7ad89d7fdc8be9674e3f3c06b194249a"},
		{"1.0.1", "fee5b0b03f5f59199778125e25e6364ce3c8c64750d7640d7f9b5c1433329505"},
		{"1.0.2", "8684f172096fa70ab65e8551f4f16fd099969e87a455f5ff1988fda36d5d7a35"},
		{"1.0.3", "06869b95b2e685752b33766b37c511051238d0ddd46fa1d632521bfc3aa74c2f"},
		{"1.0.4", "bc4fb45cb7f6370d863eba991c58ad6eefabeafd0e6dfe6406cbfce219db0cfc"},
	},
	"kimicode-plus.relay": {
		{"1.0.0", "171d2f32b2f0cc312fcd3235afb31b019ad62ac1b9907cf93374795dc9b2eddd"},
		{"1.0.1", "96d7efcf485f3e98279aacb1e79cc6c77c026a4fe73470176153ed03f0bca150"},
		{"1.0.2", "8a40452cda64470bb691d17d1b229d5e8df2ddef6541f798b2c61bd5684e8e78"},
		{"1.0.3", "5d8dd181dc4d31cfa3888d6a68983157beffadd4d59e54549b281efcc92f2c97"},
		{"1.0.4", "46dcc70e15854796fcbfcb314f7d659218e225c2ae949592603436e04df9bee1"},
		{"1.0.5", "f219b1f1943fe029b5e8bb83ff477ecb539a64b88738b875684585ba5e0dbfbc"},
		{"1.0.6", "eea8dfbc3a9c56d8af161fd87a8bd7d02783a28c10bf87b2481ac42e01aaa6b9"},
		{"1.0.7", "13c98b3ed6d471dfdce45601331e92989472470ec6a83eaedf556c7cc91ba6b0"},
		{"1.0.8", "dbe201b42582a1161c5060aa9cbb7bf5ed3ca7c9b6b13d7347951c38c9600d05"},
	},
	"kimicode-plus.scheduler": {
		{"1.1.1", "382c33716c42fb036d8dd096c5a54de5510eda75810c6d05899bf7d0bc073c19"},
		{"1.1.2", "669d3d37293b5ccbe6085a6b287d63aaa81f285a0cafa88205c6f6d4dd0da4ab"},
		{"1.1.3", "3935696a636f08bdab0c66daf714ab37fcc26c784de5612ee193087ca4b1370d"},
		{"1.1.4", "8864757ccf134e5994fa857b12086564faef8a047825ffbcb2c09a2481c19fcc"},
		{"1.1.5", "4463eac53aa5579f67cd45c0cb1d4089331ca903f2fb45e4b4ee21190ae31868"},
	},
	"kimicode-plus.snippets": {
		{"1.0.0", "9e639b669bb017acfc45cbc123badbaea5a7ba82dc0b7a52e36cf128208755b8"},
		{"1.0.1", "7b469dae5cb87262d34383130d2c39a12b6a9c5fd860b034c98acf5ac6c94639"},
		{"1.0.2", "baf7fdd6168a97ecd36b29298dbcc2ee95b2b1c86f2e0734952d62a569fba5ef"},
		{"1.0.3", "2fd283600912efbdd2c1707a0efdb12614638d6762e77822ea900f4c445a20a0"},
		{"1.0.4", "5cfe397f6e26661ffd824c1985844b764f4de5f2b42df458517153844203461e"},
		{"1.0.5", "98710ec51c5f201863fa9eb63d71a53380d342a0baaa8d5a0cab331e5d9ede22"},
	},
	"kimicode-plus.tweaks": {
		{"1.0.0", "873d8bc0098b265716b77ade6e081e8f9d6dc20fe868cefe6dbe8e23ffd6c77e"},
		{"1.0.1", "0a356aae64358e91fc2550f63f199ab4c62f884a96e6326114b70d2320c6a2c7"},
		{"1.0.2", "fa74dbbbc184166a40b1407e89e7dd875eebdfd2ac2ff621ba24a46cd7bd9705"},
		{"1.0.3", "bcf13bca7680d6632c349222950655df90d6c5fe81ca67fbd43703275648899e"},
		{"2.0.0", "480ba457d474dcbf429feddfc2f091420f69b21f778a29d805734a7763ccb3ac"},
		{"2.0.1", "7a474fe802c593c4beb8cc5cd6f32c5566cbaa20b3c38ddb08a05b7166246963"},
		{"2.0.2", "1fe33e5d5c5a34ce1ed72a1561ecdcad9cbc139bab667b3d9f2bf791234033c8"},
		{"2.0.3", "647e99abe554bab220e3dfaf5fc46de1a7ac90edeb79a532fc3018002ace6409"},
		{"2.0.4", "e5a9c2d39566c6852ff2f934671b2d3159aa9128fd0734b52c7adab4d3b3c74c"},
		{"2.0.5", "ad84e18d3c16ab0c7965c39e75fef44b23414ed1358a2eb323ff7f44feb0886b"},
		{"2.0.6", "5da3ebcaa07ddd3bf7d554b2756ec6d87e494a4532b4a9df1b6bd6e6517874bc"},
		{"2.1.0", "01b6bef35e5560c1de1b9eb73ca39ad49855f011cc3a372cc7f7f79b5e870d28"},
	},
	"kimicode-plus.worktree": {
		{"1.0.0", "163922680d9b6ece6e2a53693611cbb600a511109c857fbc23e606af08dee0c6"},
		{"1.0.1", "688cb95221d8f466aa61a0ac34a642b2e36ecec0e047c0e1bfcd524bdfd15d73"},
		{"1.0.2", "f85b26cbc52be0fc32e8e57d994319f1abefc74e60ac5659f1aaa7dbefb1a1af"},
		{"1.0.3", "dc057608bd9c633127012ad19e3cfdcec6f41fbe1e9625c942040c62f709f0a1"},
	},
}

// CurrentOfficialDigests holds the canonical content digest of each official plugin.
var CurrentOfficialDigests = map[string]string{
	"kimicode-plus.accounts":       "76551714ed238e843d09301d84ab30cb598cbe5fc198a6cfe07186bffa978313",
	"kimicode-plus.agent-config":   "0b9ac0eefd5afee53465f4eed937d2b290072a7f7957c9d22d224d0ecdb50d58",
	"kimicode-plus.browser-ext":    "04b146a1259c6155ec6dddd09168835a1a2a317a37e76b0543ace189a7bdc9dd",
	"kimicode-plus.cache-guard":    "815c61a774945523503fc753b16906862bb7b1b0468089e9d4a585ed2e2ebc43",
	"kimicode-plus.context-images": "3c2ed4b997dcdf992fb106c4644991a101f60487034c1c84d81ae4cd95a9d83d",
	"kimicode-plus.cockpit":        "43c86ecf330bcb7adf5a1c69d425db8470d5fb6baba6f268a244c98e81b316ce",
	"kimicode-plus.diagnostics":    "8ab38443885bf0a0895914a7dddc6040c13ea7fc1d2f5ba80fab26736d31a5cb",
	"kimicode-plus.guard":          "28bad8f91a7e1c13da46aa38af8724d60b9404db5caf6f4662c8ac5355899e4f",
	"kimicode-plus.kct":            "9e1a586fa6945d8257157b4ce033d8d149487008328f0d4c43378b1fcca18d6b",
	"kimicode-plus.ledger":         "e4fee8513881173c30cb443e8c807ef2ee120414bbf31aae29963d1dee682ec0",
	"kimicode-plus.model-config":   "e404a872d6a43070d11b003768e3e4c169b78f2a850b8f63b29c149dcefe4615",
	"kimicode-plus.monitor":        "f37cf67eaa0d1eb8eec9aff161dde06ca4aa396c01f88dbd3ef650d2d78427a3",
	"kimicode-plus.notifier":       "0226da9aa74804757715077e63e384ac2aedde949e5d35c24b915833a42dfb5a",
	"kimicode-plus.pass":           "89b228b434a5feb8663bd256983697903d2a82f6a0478fb717efa621e801167d",
	"kimicode-plus.pet":            "b68f2acd8b22d097ba4ca8c043993740ba043b1785d76f5669413fe677b49e49",
	"kimicode-plus.planner":        "d8ff2894f3fd98784f5a79e4cd3cb40ef7e4faab54af21934a738c5828aad5e4",
	"kimicode-plus.profiles":       "ad9a574f14ac4c86aa4e6f931a279a76988001aa0bd861b141e235cbbd608e3f",
	"kimicode-plus.relay":          "c489fe9463e99689fa910a34fcd803c0abf39c8a2a2534bbb50d1edf692c0f53",
	"kimicode-plus.scheduler":      "589eec84ad609a5d91c767d3e75b5096dfacbaade617c1ee29e389f9b0bcf9ca",
	"kimicode-plus.snippets":       "2354567e442bd51acdc664ab535ed9600a28257092293c1ebffa7bb986c10024",
	"kimicode-plus.tweaks":         "60ea608e1a386528f975fe03c7ab0027098453c47ec18fdad599dfd11018a6eb",
	"kimicode-plus.worktree":       "dcbc5280b118f0b0668e6a9334c72d6e6a8548f9ad8981878a1aa2b5a7efa88e",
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
		if id == "" || item.Version == "" || CurrentOfficialDigests[id] == "" || out[id] != nil {
			return nil, fmt.Errorf("invalid or duplicate official catalog entry %q", id)
		}
		versions := map[string][]string{item.Version: {CurrentOfficialDigests[id]}}
		for _, previous := range historicalDigests[id] {
			versions[previous.version] = append(versions[previous.version], previous.digest)
		}
		out[id] = versions
	}
	return out, nil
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

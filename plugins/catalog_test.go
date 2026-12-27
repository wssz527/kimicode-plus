package plugins_test

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	manager "enhancedkimi/internal/plugins"
	"enhancedkimi/plugins"
)

func TestOfficialCatalogMatchesCurrentPluginPackages(t *testing.T) {
	disk, err := plugins.LoadDiskPlugins(".")
	if err != nil {
		t.Fatal(err)
	}
	if err := plugins.CheckOfficialIDSet(disk); err != nil {
		t.Fatal(err)
	}
	defaults, err := plugins.BundledPlugins()
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range plugins.OfficialCatalog() {
		files := disk[item.ID]
		manifest, err := manager.ParseManifest(files["plugin.json"])
		if err != nil {
			t.Fatal(err)
		}
		if item.Name != manifest.Name || item.Description != manifest.Description || item.Version != manifest.Version || item.APIVersion != manifest.APIVersion || item.MinCoreVersion != manifest.MinCoreVersion || !slices.Equal(item.HostVersions, manifest.HostVersions) || !slices.Equal(item.Capabilities, manifest.Capabilities) {
			t.Fatalf("%s catalog metadata differs from its manifest", item.ID)
		}
		if item.Category == "" || item.EntryHint == "" || item.DefaultInstalled != (defaults[item.ID] != nil) {
			t.Fatalf("%s lacks catalog presentation metadata: %+v", item.ID, item)
		}
		if got := manager.ContentDigest(files); got != plugins.CurrentOfficialDigests[item.ID] {
			t.Fatalf("%s runtime content digest = %s, want %s", item.ID, got, plugins.CurrentOfficialDigests[item.ID])
		}
	}
}

func TestOfficialDigestSetsPreservesWave1AHistory(t *testing.T) {
	sets, err := plugins.OfficialDigestSets()
	if err != nil {
		t.Fatal(err)
	}
	for _, tt := range []struct{ id, version, digest string }{
		{"kimicode-plus.worktree", "1.0.3", "dc057608bd9c633127012ad19e3cfdcec6f41fbe1e9625c942040c62f709f0a1"},
		{"kimicode-plus.pass", "1.0.6", "5db03d46494072eea089c66c6b336563c6d03cf7ba397749644c675e5b6b92c3"},
		{"kimicode-plus.guard", "1.0.6", "4f15328c8443c781bd26987400718f253482d7dc2085c1a7c6977680224b199a"},
		{"kimicode-plus.snippets", "1.0.5", "98710ec51c5f201863fa9eb63d71a53380d342a0baaa8d5a0cab331e5d9ede22"},
		{"kimicode-plus.relay", "1.0.7", "13c98b3ed6d471dfdce45601331e92989472470ec6a83eaedf556c7cc91ba6b0"},
		{"kimicode-plus.planner", "1.0.14", "e246fb71aba21d4b4a6de8543c6371721df938fac9893a191b114d221bac08de"},
		{"kimicode-plus.pet", "1.0.7", "f634327a697aa3cb2bac1a3dfeb7b8fa65b1f3edb3eb90b2f094c7c337f650e9"},
		{"kimicode-plus.notifier", "1.1.5", "4c72a1394aa8bd23d7fede02c372dc0cf209279f8ddc55859cf94b7ed83983f1"},
		{"kimicode-plus.kct", "1.0.12", "d82e37ff1a16f8be38a6bc94f488dbdd162ddc433ec3cb247670e6a616f6d611"},
		{"kimicode-plus.cache-guard", "1.0.8", "98b7bdcfe5135c39878fc1373b6fa877b30fe35753765654c6ce10e300596cb0"},
		{"kimicode-plus.model-config", "1.0.7", "a002728d2c4c498752534a87023af8382bca58e2ca7fc43f753d6b819e8f69fd"},
		{"kimicode-plus.profiles", "1.0.4", "bc4fb45cb7f6370d863eba991c58ad6eefabeafd0e6dfe6406cbfce219db0cfc"},
		{"kimicode-plus.agent-config", "1.0.5", "5682adfe7197a6b50b6477662fad210af1f30ff48c6938a4db8b8ca8470352b1"},
		{"kimicode-plus.scheduler", "1.1.5", "4463eac53aa5579f67cd45c0cb1d4089331ca903f2fb45e4b4ee21190ae31868"},
		{"kimicode-plus.tweaks", "2.0.6", "5da3ebcaa07ddd3bf7d554b2756ec6d87e494a4532b4a9df1b6bd6e6517874bc"},
		{"kimicode-plus.cockpit", "1.0.4", "e3ede7f37204f371e0468a5c29c4ea277b6165fbe7c6a7333e7a9c2e75b8af50"},
		{"kimicode-plus.cockpit", "1.0.5", "34548783703acd4aaeb4ef7d836df815ea1d41e1bfc2294fed00b9bb0c1ddd1b"},
		{"kimicode-plus.cockpit", "1.0.6", "54ff16dfb5796ce1c3a8ab6215b2e7915e42e42478eb1f46cf082a523d5a2306"},
		{"kimicode-plus.guard", "1.0.4", "dd4cefad94260a8625f87741d1b24946ab703797dd5d4d07471b9b3e0b3ead30"},
		{"kimicode-plus.relay", "1.0.2", "8a40452cda64470bb691d17d1b229d5e8df2ddef6541f798b2c61bd5684e8e78"},
		{"kimicode-plus.relay", "1.0.3", "5d8dd181dc4d31cfa3888d6a68983157beffadd4d59e54549b281efcc92f2c97"},
		{"kimicode-plus.snippets", "1.0.2", "baf7fdd6168a97ecd36b29298dbcc2ee95b2b1c86f2e0734952d62a569fba5ef"},
		{"kimicode-plus.ledger", "1.0.3", "7c02ce623aabbe86bd9495aa261bbb481025f640b1165bd3e4bea5e0931f7fbe"},
		{"kimicode-plus.accounts", "1.1.1", "f8f422518d0a254de7769423fd186506cf4696b81d39f62e2d01bbfccaf5d32e"},
		{"kimicode-plus.agent-config", "1.0.2", "e0635655ad4b3d11eb83197a8af6b84e5bf3efa1d819be926cd68a289db75e4f"},
		{"kimicode-plus.cache-guard", "1.0.2", "d1eb443b1ff46ba371dd5682fabca371898b80f2d435dcc3573967011a6529dc"},
		{"kimicode-plus.model-config", "1.0.2", "754fcb8288f50ae583df29462311c1f1a6c0009657ef48181f3f89a0e1af2dcb"},
		{"kimicode-plus.planner", "1.0.11", "de9b3b2a523cc2683c3ec4091112479f2bfce72e3ff271b62e8755d0803d041e"},
		{"kimicode-plus.profiles", "1.0.2", "8684f172096fa70ab65e8551f4f16fd099969e87a455f5ff1988fda36d5d7a35"},
		{"kimicode-plus.diagnostics", "1.0.2", "c1a6b7132c4100bad6d4de54986eb436126ad75f45d907e503998b9593b69484"},
		{"kimicode-plus.kct", "1.0.11", "74899409f9094f6d1391bc702373d06c10042c0c5d528be58618e3bbbf994180"},
		{"kimicode-plus.monitor", "1.1.5", "e19f58467d22e42034ad562ff74bba2417e917c668ab640a996d4cbedec504ac"},
		{"kimicode-plus.monitor", "1.1.6", "5997c0e6c149b78aab75e1d55ec500abae08a989801bb0318385b3264972833c"},
		{"kimicode-plus.monitor", "1.1.7", "19a7bdec12f2867ea750aa72b51e2f1dcd84ecffbee8c59622633816f97814d8"},
		{"kimicode-plus.notifier", "1.1.2", "bd216015d4aebe128cc8adbf2d47b1cb2b70ee0d4458fce154a247dd2647c01d"},
		{"kimicode-plus.pass", "1.0.2", "312f2cad273dda5270eadcd7f76db6c0dd5bb3ac5ecc542f038fba49988b7bd3"},
		{"kimicode-plus.pet", "1.0.5", "705be00109e8c03f560962ac9d156812b38a34969a58cf777bffcaa0fd209d93"},
		{"kimicode-plus.scheduler", "1.1.3", "3935696a636f08bdab0c66daf714ab37fcc26c784de5612ee193087ca4b1370d"},
		{"kimicode-plus.tweaks", "1.0.2", "fa74dbbbc184166a40b1407e89e7dd875eebdfd2ac2ff621ba24a46cd7bd9705"},
		{"kimicode-plus.tweaks", "1.0.3", "bcf13bca7680d6632c349222950655df90d6c5fe81ca67fbd43703275648899e"},
		{"kimicode-plus.tweaks", "2.0.0", "480ba457d474dcbf429feddfc2f091420f69b21f778a29d805734a7763ccb3ac"},
		{"kimicode-plus.tweaks", "2.0.2", "1fe33e5d5c5a34ce1ed72a1561ecdcad9cbc139bab667b3d9f2bf791234033c8"},
		{"kimicode-plus.worktree", "1.0.1", "688cb95221d8f466aa61a0ac34a642b2e36ecec0e047c0e1bfcd524bdfd15d73"},
		{"kimicode-plus.accounts", "1.1.2", "8a05626d621a01960011a99647ed6fedc6d56896d335eea16683c4e1fa91ece9"},
		{"kimicode-plus.cache-guard", "1.0.3", "f61179f84e5ce0f4df692552b2ff6fae764ee9ed7ef130a43d76f1733187d64a"},
		{"kimicode-plus.cockpit", "1.0.7", "cf86bc3047fec956cd0c8355acae4c732219944adcd1bedc0fe604928c3a9dee"},
		{"kimicode-plus.cockpit", "1.0.8", "809cd5a8c2fa82bf5cf25536261531ea85dcfa60ead5ca94810f26880f85f224"},
		{"kimicode-plus.tweaks", "2.0.4", "e5a9c2d39566c6852ff2f934671b2d3159aa9128fd0734b52c7adab4d3b3c74c"},
		{"kimicode-plus.monitor", "1.1.8", "2be6f07ea12556ac48856b1023aa2ddf3744d905727ae3224c3fc860faa06ebc"},
		{"kimicode-plus.notifier", "1.1.3", "d20a6102b14b0228ce584dedcdb25a22bc6b446a697a5b4ba65052e5bc53cf50"},
		{"kimicode-plus.pass", "1.0.3", "82538c8b3f7edc54b0c474e64a2de2bb2921dfb4217d704a31bb5ebcad3a8899"},
		{"kimicode-plus.planner", "1.0.12", "137e5a893a2b5fadc747d26350bc97b0eae302d71e3ff754c85c99717d5005cf"},
		{"kimicode-plus.relay", "1.0.4", "46dcc70e15854796fcbfcb314f7d659218e225c2ae949592603436e04df9bee1"},
		{"kimicode-plus.accounts", "1.1.3", "b60491a4ff115118aa8d61a0904f007d19b98137fad23442abbe4317497bcd0d"},
		{"kimicode-plus.cache-guard", "1.0.5", "dd4d0dca7aeee97bd45f78f2de640bf24185aaa9a40bc61a7251c57e44f07ee2"},
		{"kimicode-plus.cache-guard", "1.0.4", "790bda70de4a8332d05227b6636ead35ae8d0753a8dcc67989441bd50637bc36"},
		{"kimicode-plus.accounts", "1.1.6", "91b72c18641bd64e0c8fc16db5a1dd05d0d0b44105ff064689665080aec2fbac"},
		{"kimicode-plus.cockpit", "1.0.12", "04db08db2989d427ce45ab155e6643924378a10cc940eb43d4528e00b0bb90b5"},
	} {
		if got := sets[tt.id][tt.version]; !slices.Contains(got, tt.digest) {
			t.Errorf("%s %s trusted digests = %v, missing %s", tt.id, tt.version, got, tt.digest)
		}
	}
}

func TestLoadDiskPluginsSkipsStandaloneSourceTrees(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"future", "future-src", "another-src", ".hidden", "example-hello", "build"} {
		dir := filepath.Join(root, name)
		if err := os.Mkdir(dir, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "plugin.json"), []byte(`{"id":"kimicode-plus.`+name+`"}`), 0600); err != nil {
			t.Fatal(err)
		}
	}
	loaded, err := plugins.LoadDiskPlugins(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(loaded) != 1 || loaded["kimicode-plus.future"] == nil {
		t.Fatalf("expected only the release plugin, got %v", loaded)
	}
}

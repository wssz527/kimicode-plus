package tomlcfg

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestParseRewriteAndSafeConfigTOMLRoundTrip(t *testing.T) {
	src := strings.Join([]string{
		`# user comment preserved`,
		`default_model = "prov/a"`,
		``,
		`[secondary_model]`,
		`default_model = "prov/a"`,
		``,
		`[secondary_model.models]`,
		`"prov/a" = "Alpha"`,
		`"prov/b" = "Beta"`,
		``,
		`[subagent]`,
		`timeout_ms = 60000`,
		``,
	}, "\n")

	rewritten, err := RewriteAgentPoolConfigTOMLWithRuntime(
		[]byte(src),
		false,
		[]AgentPoolEntry{{Key: "prov/b", Desc: "Beta"}, {Key: "prov/a", Desc: "Alpha"}},
		"prov/b",
		[]IntFieldPatch{{Section: "subagent", Canonical: "timeout_ms", Aliases: []string{"timeoutMs"}, Op: IntFieldSet, Value: 90000}},
	)
	if err != nil {
		t.Fatalf("RewriteAgentPoolConfigTOMLWithRuntime: %v", err)
	}
	if !strings.Contains(string(rewritten), "# user comment preserved") {
		t.Fatalf("comment lost:\n%s", rewritten)
	}
	doc, err := ParseTOMLDocument(string(rewritten))
	if err != nil {
		t.Fatalf("ParseTOMLDocument: %v", err)
	}
	sub, _ := doc["subagent"].(map[string]any)
	if sub["timeout_ms"] != int64(90000) {
		t.Fatalf("subagent.timeout_ms = %#v, want 90000", sub["timeout_ms"])
	}

	dir := t.TempDir()
	cfgPath := filepath.Join(dir, "config.toml")
	if err := os.WriteFile(cfgPath, []byte(src), 0o600); err != nil {
		t.Fatal(err)
	}
	root, err := OpenSafeKimiHomeRoot(dir)
	if err != nil {
		t.Fatalf("OpenSafeKimiHomeRoot: %v", err)
	}
	defer root.Close()
	readBack, err := ReadSafeConfigTOML(root)
	if err != nil || string(readBack) != src {
		t.Fatalf("ReadSafeConfigTOML mismatch: err=%v", err)
	}
	if err := WriteSafeConfigTOMLAtomicIfUnchanged(root, readBack, rewritten); err != nil {
		t.Fatalf("WriteSafeConfigTOMLAtomicIfUnchanged: %v", err)
	}
}

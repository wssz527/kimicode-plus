package tomlcfg

import (
	"strings"
	"testing"
)

func TestRewriteOrderedPool_OrderEmptyDescEffortOnlyAndEmbeddedQuotes(t *testing.T) {
	original := []byte("model = \"main\"\n")
	entries := []AgentPoolEntry{
		{Key: "z_provider/fast_v1", Desc: "", Effort: ""},
		{Key: "a_provider/think_only", Desc: "", Effort: "high"},
		{Key: "m_provider/\"quoted\"_model", Desc: "use \"exact\" \\ quote", Effort: "xhigh"},
		{Key: "b_provider/plain_quote", Desc: "say \"hi\" only", Effort: ""},
	}
	providers := []string{"openai", "anthropic/\"beta\""}
	rule := "prefer \"fast\" model\nfallback safely"

	out, err := RewriteOrderedPool(original, entries, providers, true, rule, nil)
	if err != nil {
		t.Fatalf("RewriteOrderedPool returned error: %v", err)
	}
	text := string(out)

	// Empty description must stay empty (not backfilled with key), effort-only
	// must serialize as { effort = ... }, and effort=="" must stay a plain string.
	wantLines := []string{
		`follow_main = true`,
		`providers = ["openai", "anthropic/\"beta\""]`,
		`rule = "prefer \"fast\" model\nfallback safely"`,
		`"z_provider/fast_v1" = ""`,
		`"a_provider/think_only" = { effort = "high" }`,
		`"m_provider/\"quoted\"_model" = { description = "use \"exact\" \\ quote", effort = "xhigh" }`,
		`"b_provider/plain_quote" = "say \"hi\" only"`,
	}
	for _, want := range wantLines {
		if !strings.Contains(text, want) {
			t.Fatalf("output missing expected line %q:\n%s", want, text)
		}
	}

	// Verify exact candidate order in serialized [secondary_model.models].
	pos0 := strings.Index(text, `"z_provider/fast_v1" = `)
	pos1 := strings.Index(text, `"a_provider/think_only" = `)
	pos2 := strings.Index(text, `"m_provider/\"quoted\"_model" = `)
	pos3 := strings.Index(text, `"b_provider/plain_quote" = `)
	if !(pos0 >= 0 && pos0 < pos1 && pos1 < pos2 && pos2 < pos3) {
		t.Fatalf("unexpected model key order (%d, %d, %d, %d):\n%s", pos0, pos1, pos2, pos3, text)
	}

	// Round-trip parse verification.
	doc, err := ParseTOMLDocument(text)
	if err != nil {
		t.Fatalf("ParseTOMLDocument failed: %v", err)
	}
	sec := doc["secondary_model"].(map[string]any)
	if gotFollow, _ := sec["follow_main"].(bool); !gotFollow {
		t.Fatalf("expected follow_main=true, got %#v", sec["follow_main"])
	}
	if gotRule, _ := sec["rule"].(string); gotRule != rule {
		t.Fatalf("rule mismatch: got %q, want %q", gotRule, rule)
	}
	gotProviders, ok := tomlStringSlice(sec["providers"])
	if !ok || len(gotProviders) != len(providers) || gotProviders[0] != providers[0] || gotProviders[1] != providers[1] {
		t.Fatalf("providers mismatch: got %#v, want %#v", sec["providers"], providers)
	}
	models := sec["models"].(map[string]any)
	if got, ok := models["z_provider/fast_v1"].(string); !ok || got != "" {
		t.Fatalf("empty desc mismatch: got %#v", models["z_provider/fast_v1"])
	}
	effortOnly := models["a_provider/think_only"].(map[string]any)
	if len(effortOnly) != 1 || effortOnly["effort"] != "high" {
		t.Fatalf("effort-only entry mismatch: got %#v", effortOnly)
	}
	both := models["m_provider/\"quoted\"_model"].(map[string]any)
	if len(both) != 2 || both["description"] != "use \"exact\" \\ quote" || both["effort"] != "xhigh" {
		t.Fatalf("quoted object entry mismatch: got %#v", both)
	}
}

func TestRewriteOrderedPool_DropsObsoleteKeysAndOmitsFalseOrEmptyGlobals(t *testing.T) {
	original := []byte(strings.Join([]string{
		`model = "main"`,
		``,
		`[secondary_model]`,
		`default_model = "old_a"`,
		`defaultModel = "old_b"`,
		`model = "old_c"`,
		`force = true`,
		`default_effort = "high"`,
		`defaultEffort = "medium"`,
		`follow_main = true`,
		`followMain = true`,
		`providers = ["legacy"]`,
		`rule = "old rule"`,
		``,
		`[secondary_model.models]`,
		`"old/model" = "old desc"`,
		``,
	}, "\n"))

	entries := []AgentPoolEntry{
		{Key: "only/one_model", Desc: "", Effort: "low"},
	}
	out, err := RewriteOrderedPool(original, entries, nil, false, "", nil)
	if err != nil {
		t.Fatalf("RewriteOrderedPool returned error: %v", err)
	}
	text := string(out)

	for _, forbidden := range []string{
		"default_model",
		"defaultModel",
		"force =",
		"default_effort",
		"defaultEffort",
		"follow_main",
		"followMain",
		"providers",
		"rule =",
		"old/model",
	} {
		if strings.Contains(text, forbidden) {
			t.Fatalf("output still contains %q:\n%s", forbidden, text)
		}
	}
	if !strings.Contains(text, `"only/one_model" = { effort = "low" }`) {
		t.Fatalf("output missing effort-only entry:\n%s", text)
	}
	doc, err := ParseTOMLDocument(text)
	if err != nil {
		t.Fatalf("ParseTOMLDocument failed: %v", err)
	}
	if doc["model"] != "main" {
		t.Fatalf("root model should be preserved, got %#v", doc["model"])
	}
	sec := doc["secondary_model"].(map[string]any)
	if _, exists := sec["model"]; exists {
		t.Fatalf("obsolete secondary_model.model should be removed, got %#v", sec["model"])
	}
}

func TestRewriteOrderedPool_PreservesFieldsCommentsCRLFAndNestedTables(t *testing.T) {
	original := []byte(strings.Join([]string{
		`# top-level comment`,
		`model = "main"`,
		``,
		`[secondary_model]`,
		`# keep secondary comment`,
		`custom_note = "contains \"quotes\" and # hash"`,
		`default_model = "legacy"`,
		`force = false`,
		`follow_main = true`,
		``,
		`[secondary_model.models]`,
		`"old/a" = "old"`,
		``,
		`[secondary_model.nested]`,
		`# nested comment`,
		`enabled = true`,
		`label = "nested \"value\""`,
		``,
		`[[secondary_model.hooks]]`,
		`name = "audit"`,
		``,
		`[other]`,
		`keep = 42`,
		``,
	}, "\r\n"))

	// Clear explicit entries and global pool fields while preserving custom fields,
	// comments, CRLF line endings, and nested tables.
	out, err := RewriteOrderedPool(original, nil, nil, false, "", nil)
	if err != nil {
		t.Fatalf("RewriteOrderedPool returned error: %v", err)
	}
	text := string(out)
	if !strings.Contains(text, "\r\n") {
		t.Fatalf("expected CRLF line endings to be preserved:\n%q", text)
	}
	if strings.Contains(strings.ReplaceAll(text, "\r\n", ""), "\n") {
		t.Fatalf("found bare LF in CRLF output:\n%q", text)
	}

	for _, want := range []string{
		`# top-level comment`,
		`model = "main"`,
		`# keep secondary comment`,
		`custom_note = "contains \"quotes\" and # hash"`,
		`[secondary_model.nested]`,
		`# nested comment`,
		`enabled = true`,
		`label = "nested \"value\""`,
		`[[secondary_model.hooks]]`,
		`name = "audit"`,
		`[other]`,
		`keep = 42`,
	} {
		if !strings.Contains(text, want) {
			t.Fatalf("output missing preserved content %q:\n%s", want, text)
		}
	}

	doc, err := ParseTOMLDocument(strings.ReplaceAll(text, "\r\n", "\n"))
	if err != nil {
		t.Fatalf("ParseTOMLDocument failed: %v", err)
	}
	sec := doc["secondary_model"].(map[string]any)
	if _, exists := sec["models"]; exists {
		t.Fatalf("expected models to be cleared, got %#v", sec["models"])
	}
	if sec["custom_note"] != `contains "quotes" and # hash` {
		t.Fatalf("preserved fields mismatch: %#v", sec)
	}
	nested := sec["nested"].(map[string]any)
	if nested["enabled"] != true || nested["label"] != `nested "value"` {
		t.Fatalf("nested table mismatch: %#v", nested)
	}
}

func TestRewriteOrderedPool_PreservesRootInlineAndDottedFields(t *testing.T) {
	t.Run("root_inline_table", func(t *testing.T) {
		original := []byte("secondary_model = { default_model = \"old\", force = true, custom = \"keep \\\"q\\\"\" }\n")
		out, err := RewriteOrderedPool(original, []AgentPoolEntry{{Key: "m/1", Desc: "", Effort: "high"}}, nil, false, "", nil)
		if err != nil {
			t.Fatalf("RewriteOrderedPool failed: %v", err)
		}
		doc, err := ParseTOMLDocument(string(out))
		if err != nil {
			t.Fatalf("ParseTOMLDocument failed: %v", err)
		}
		sec := doc["secondary_model"].(map[string]any)
		if sec["custom"] != `keep "q"` {
			t.Fatalf("expected preserved custom field, got %#v", sec["custom"])
		}
		if _, exists := sec["default_model"]; exists {
			t.Fatalf("obsolete default_model should be dropped: %#v", sec)
		}
	})

	t.Run("root_dotted_with_nested_table", func(t *testing.T) {
		original := []byte(strings.Join([]string{
			`secondary_model.root_keep = "from_root"`,
			`secondary_model.default_effort = "low"`,
			``,
			`[secondary_model.nested]`,
			`flag = true`,
			``,
		}, "\n"))
		out, err := RewriteOrderedPool(original, nil, []string{"p1"}, true, "", nil)
		if err != nil {
			t.Fatalf("RewriteOrderedPool failed: %v", err)
		}
		doc, err := ParseTOMLDocument(string(out))
		if err != nil {
			t.Fatalf("ParseTOMLDocument failed: %v", err)
		}
		sec := doc["secondary_model"].(map[string]any)
		if sec["root_keep"] != "from_root" {
			t.Fatalf("expected root_keep preserved, got %#v", sec["root_keep"])
		}
		if gotFollow, _ := sec["follow_main"].(bool); !gotFollow {
			t.Fatalf("expected follow_main=true, got %#v", sec["follow_main"])
		}
		nested := sec["nested"].(map[string]any)
		if nested["flag"] != true {
			t.Fatalf("expected nested.flag=true, got %#v", nested["flag"])
		}
	})
}

func TestRewriteOrderedPool_AtomicWithRuntimePatches(t *testing.T) {
	original := []byte(strings.Join([]string{
		`[secondary_model.models]`,
		`"first/m" = "one"`,
		`"second/m" = "two"`,
		``,
		`[subagent]`,
		`timeout_ms = 30000`,
		``,
		`[loop_control]`,
		`max_steps_per_turn = 20`,
		``,
	}, "\n"))

	entries := []AgentPoolEntry{
		{Key: "second/m", Desc: "two", Effort: "medium"},
		{Key: "first/m", Desc: "", Effort: ""},
	}
	patches := []IntFieldPatch{
		{
			Section:   "subagent",
			Canonical: "timeout_ms",
			Aliases:   []string{"timeoutMs"},
			Op:        IntFieldRestore,
		},
		{
			Section:   "loop_control",
			Canonical: "max_steps_per_turn",
			Op:        IntFieldSet,
			Value:     50,
		},
	}

	out, err := RewriteOrderedPool(original, entries, []string{"p1"}, false, "", patches)
	if err != nil {
		t.Fatalf("RewriteOrderedPool with runtime patches failed: %v", err)
	}
	text := string(out)
	doc, err := ParseTOMLDocument(text)
	if err != nil {
		t.Fatalf("ParseTOMLDocument failed: %v", err)
	}
	if _, exists := doc["subagent"]; exists {
		t.Fatalf("expected cleared [subagent] to be removed, got %#v", doc["subagent"])
	}
	loopCtrl := doc["loop_control"].(map[string]any)
	if got, ok := loopCtrl["max_steps_per_turn"].(int64); !ok || got != 50 {
		t.Fatalf("expected loop_control.max_steps_per_turn=50, got %#v", loopCtrl["max_steps_per_turn"])
	}
	if strings.Index(text, `"second/m" = `) > strings.Index(text, `"first/m" = `) {
		t.Fatalf("expected reordered models (second/m before first/m):\n%s", text)
	}
}

func TestRewriteOrderedPool_CanonicalizesSecondaryModelAlias(t *testing.T) {
	original := []byte(strings.Join([]string{
		`[secondaryModel]`,
		`followMain = true`,
		`defaultModel = "legacy"`,
		`custom_keep = "yes"`,
		``,
		`[secondaryModel.models]`,
		`"old/a" = "old"`,
		``,
		`[secondaryModel.extra]`,
		`v = 1`,
		``,
	}, "\n"))

	out, err := RewriteOrderedPool(original, []AgentPoolEntry{{Key: "new/a", Desc: "", Effort: "high"}}, nil, false, "", nil)
	if err != nil {
		t.Fatalf("RewriteOrderedPool failed on secondaryModel alias: %v", err)
	}
	text := string(out)
	doc, err := ParseTOMLDocument(text)
	if err != nil {
		t.Fatalf("ParseTOMLDocument failed: %v", err)
	}
	if _, exists := doc["secondaryModel"]; exists {
		t.Fatalf("expected secondaryModel alias to be canonicalized:\n%s", text)
	}
	sec := doc["secondary_model"].(map[string]any)
	if sec["custom_keep"] != "yes" {
		t.Fatalf("expected custom_keep to be preserved: %#v", sec)
	}
	extra := sec["extra"].(map[string]any)
	if got, ok := extra["v"].(int64); !ok || got != 1 {
		t.Fatalf("expected [secondary_model.extra].v=1, got %#v", extra["v"])
	}
}

func TestRewriteOrderedPool_RejectsLossyOrInvalidInputs(t *testing.T) {
	cases := []struct {
		name     string
		original string
		entries  []AgentPoolEntry
	}{
		{
			name:     "invalid_toml_syntax",
			original: "[secondary_model]\nrule = \"unclosed\n",
		},
		{
			name:     "non_table_secondary_model",
			original: "secondary_model = \"bad\"\n",
		},
		{
			name:     "array_secondary_model",
			original: "[[secondary_model]]\nname = \"bad\"\n",
		},
		{
			name:     "managed_key_as_subtable",
			original: "[secondary_model.providers]\nfoo = \"bar\"\n",
		},
		{
			name:     "non_table_models",
			original: "[secondary_model]\nmodels = [\"a\"]\n",
		},
		{
			name:     "empty_entry_key",
			original: "",
			entries:  []AgentPoolEntry{{Key: "", Desc: "desc"}},
		},
		{
			name:     "duplicate_entry_key",
			original: "",
			entries: []AgentPoolEntry{
				{Key: "dup/m", Desc: "a"},
				{Key: "dup/m", Desc: "b"},
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := RewriteOrderedPool([]byte(tc.original), tc.entries, nil, false, "", nil); err == nil {
				t.Fatalf("expected error for case %s, got nil", tc.name)
			}
		})
	}
}

func TestRewriteAgentPoolConfigTOML_LegacyBehaviorPreserved(t *testing.T) {
	entries := []AgentPoolEntry{
		{Key: "a/m", Desc: "", Effort: "high"},
	}
	out, err := RewriteAgentPoolConfigTOML([]byte(""), false, entries, "a/m")
	if err != nil {
		t.Fatalf("legacy RewriteAgentPoolConfigTOML failed: %v", err)
	}
	text := string(out)
	if !strings.Contains(text, `default_model = "a/m"`) || !strings.Contains(text, `"a/m" = "a/m"`) {
		t.Fatalf("legacy RewriteAgentPoolConfigTOML behavior changed:\n%s", text)
	}
}

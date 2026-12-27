package desktop

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestReadSecondaryModelAndDecodeV2(t *testing.T) {
	rawCamel := json.RawMessage(`{
		"secondaryModel": {
			"models": {
				"openai/gpt_5_mini": "fast helper",
				"anthropic/claude_sonnet": {"description": "deep coder", "effort": "high"},
				"google/gemini_pro": {"effort": "medium"}
			},
			"providers": ["anthropic", "openai/azure_east"],
			"followMain": true,
			"rule": "复杂推理优先 claude"
		}
	}`)
	sec, err := readSecondaryModel(rawCamel)
	if err != nil {
		t.Fatalf("readSecondaryModel failed: %v", err)
	}
	parsed := decodeAgentSecondaryModel(sec)
	entries := orderedModelEntries(parsed.Models)
	if len(entries) != 3 {
		t.Fatalf("expected 3 entries, got %d", len(entries))
	}
	if entries[0].Key != "openai/gpt_5_mini" || entries[0].Desc != "fast helper" || entries[0].Effort != "" {
		t.Fatalf("unexpected entry[0]: %+v", entries[0])
	}
	if entries[1].Key != "anthropic/claude_sonnet" || entries[1].Desc != "deep coder" || entries[1].Effort != "high" {
		t.Fatalf("unexpected entry[1]: %+v", entries[1])
	}
	if entries[2].Key != "google/gemini_pro" || entries[2].Desc != "" || entries[2].Effort != "medium" {
		t.Fatalf("unexpected entry[2]: %+v", entries[2])
	}
	if !sameStringSlice(parsed.Providers, []string{"anthropic", "openai/azure_east"}) {
		t.Fatalf("unexpected providers: %+v", parsed.Providers)
	}
	if !parsed.FollowMain {
		t.Fatalf("expected followMain=true")
	}
	if parsed.Rule != "复杂推理优先 claude" {
		t.Fatalf("unexpected rule: %q", parsed.Rule)
	}
	if parsed.DefaultModel != "" {
		t.Fatalf("expected empty defaultModel, got %q", parsed.DefaultModel)
	}

	// Non-null secondary_model takes precedence over secondaryModel.
	rawBoth := json.RawMessage(`{
		"secondaryModel": {"rule": "camel"},
		"secondary_model": {"rule": "snake", "follow_main": true}
	}`)
	secBoth, err := readSecondaryModel(rawBoth)
	if err != nil {
		t.Fatalf("readSecondaryModel both failed: %v", err)
	}
	parsedBoth := decodeAgentSecondaryModel(secBoth)
	if parsedBoth.Rule != "snake" || !parsedBoth.FollowMain {
		t.Fatalf("expected snake secondary_model to win, got %+v", parsedBoth)
	}

	// Null secondary_model falls back to non-null secondaryModel.
	rawFallback := json.RawMessage(`{
		"secondary_model": null,
		"secondaryModel": {"rule": "camel_fallback"}
	}`)
	secFallback, err := readSecondaryModel(rawFallback)
	if err != nil {
		t.Fatalf("readSecondaryModel fallback failed: %v", err)
	}
	if got := decodeAgentSecondaryModel(secFallback).Rule; got != "camel_fallback" {
		t.Fatalf("expected camel_fallback, got %q", got)
	}
}

func TestAgentPoolStateRevisionCoversAllFieldsAndOrder(t *testing.T) {
	baseEntries := []agentPoolEntry{
		{Key: "openai/gpt_5", Desc: "a", Effort: "low"},
		{Key: "anthropic/claude_4", Desc: "b", Effort: "high"},
	}
	baseProviders := []string{"openai", "anthropic"}
	base := agentPoolStateRevision(baseEntries, baseProviders, true, "rule-1", "", 60000, 100)

	cases := []struct {
		name string
		rev  string
	}{
		{"entries order", agentPoolStateRevision([]agentPoolEntry{baseEntries[1], baseEntries[0]}, baseProviders, true, "rule-1", "", 60000, 100)},
		{"entry effort", agentPoolStateRevision([]agentPoolEntry{{Key: "openai/gpt_5", Desc: "a", Effort: "medium"}, baseEntries[1]}, baseProviders, true, "rule-1", "", 60000, 100)},
		{"providers order", agentPoolStateRevision(baseEntries, []string{"anthropic", "openai"}, true, "rule-1", "", 60000, 100)},
		{"followMain", agentPoolStateRevision(baseEntries, baseProviders, false, "rule-1", "", 60000, 100)},
		{"rule", agentPoolStateRevision(baseEntries, baseProviders, true, "rule-2", "", 60000, 100)},
		{"defaultModel", agentPoolStateRevision(baseEntries, baseProviders, true, "rule-1", "openai/gpt_5", 60000, 100)},
		{"timeoutMs", agentPoolStateRevision(baseEntries, baseProviders, true, "rule-1", "", 120000, 100)},
		{"maxSteps", agentPoolStateRevision(baseEntries, baseProviders, true, "rule-1", "", 60000, 200)},
	}
	for _, tc := range cases {
		if tc.rev == base {
			t.Fatalf("revision did not change when %s changed", tc.name)
		}
	}

	// Nil slices and empty slices produce identical revisions, and legacy wrapper matches default modern fields.
	nilRev := agentPoolStateRevision(nil, nil, false, "", "m1", 60000, 50)
	emptyRev := agentPoolStateRevision([]agentPoolEntry{}, []string{}, false, "", "m1", 60000, 50)
	legacyRev := agentPoolRevision([]agentPoolEntry{}, "m1", 60000, 50)
	if nilRev != emptyRev || nilRev != legacyRev {
		t.Fatalf("expected nil/empty/legacy revisions to match: %s vs %s vs %s", nilRev, emptyRev, legacyRev)
	}
}

func TestAgentPoolSetPayloadV2Validation(t *testing.T) {
	// Rejects defaultModel in v2.
	if _, err := agentPoolSetPayload(map[string]any{
		"poolVersion":  float64(2),
		"revision":     "rev",
		"defaultModel": "openai/gpt_5",
	}); err == nil {
		t.Fatalf("expected error when defaultModel is passed to poolVersion 2")
	}

	// Rejects unsupported poolVersion.
	if _, err := agentPoolSetPayload(map[string]any{
		"poolVersion": float64(3),
		"revision":    "rev",
		"followMain":  true,
	}); err == nil {
		t.Fatalf("expected error for unsupported poolVersion")
	}

	// Allows empty entries without clearPool (clears explicit models only).
	req, err := agentPoolSetPayload(map[string]any{
		"poolVersion": float64(2),
		"revision":    "rev",
		"entries":     []any{},
	})
	if err != nil {
		t.Fatalf("expected entries:[] to be valid in v2, got: %v", err)
	}
	if !req.HasEntries || len(req.Entries) != 0 || req.ClearPool {
		t.Fatalf("unexpected parsed request: %+v", req)
	}

	// Distinguishes omitted effort vs explicit empty effort.
	reqEffort, err := agentPoolSetPayload(map[string]any{
		"poolVersion": float64(2),
		"revision":    "rev",
		"entries": []any{
			map[string]any{"key": "a/b_1", "desc": "d1"},
			map[string]any{"key": "a/b_2", "desc": "d2", "effort": ""},
			map[string]any{"key": "a/b_3", "desc": "d3", "effort": "high"},
		},
		"providers":  []any{},
		"followMain": false,
		"rule":       "",
	})
	if err != nil {
		t.Fatalf("unexpected v2 payload error: %v", err)
	}
	if reqEffort.EntryInputs[0].HasEffort {
		t.Fatalf("entry 0 effort should be omitted")
	}
	if !reqEffort.EntryInputs[1].HasEffort || reqEffort.EntryInputs[1].Entry.Effort != "" {
		t.Fatalf("entry 1 effort should be explicit clear, got %+v", reqEffort.EntryInputs[1])
	}
	if !reqEffort.EntryInputs[2].HasEffort || reqEffort.EntryInputs[2].Entry.Effort != "high" {
		t.Fatalf("entry 2 effort should be high, got %+v", reqEffort.EntryInputs[2])
	}
	if !reqEffort.HasProviders || len(reqEffort.Providers) != 0 || !reqEffort.HasFollowMain || reqEffort.FollowMain || !reqEffort.HasRule || reqEffort.Rule != "" {
		t.Fatalf("expected global clear flags to be preserved, got %+v", reqEffort)
	}

	// clearPool rejects non-empty global fields.
	for _, bad := range []map[string]any{
		{"poolVersion": float64(2), "revision": "r", "clearPool": true, "providers": []any{"openai"}},
		{"poolVersion": float64(2), "revision": "r", "clearPool": true, "followMain": true},
		{"poolVersion": float64(2), "revision": "r", "clearPool": true, "rule": "keep"},
	} {
		if _, err := agentPoolSetPayload(bad); err == nil {
			t.Fatalf("expected clearPool conflict error for %+v", bad)
		}
	}

	// Legacy payload rejects modern top-level fields.
	if _, err := agentPoolSetPayload(map[string]any{
		"revision":   "rev",
		"followMain": true,
	}); err == nil {
		t.Fatalf("expected legacy payload to reject followMain")
	}
}

func TestResolveAgentPoolEntriesV2EffortInheritance(t *testing.T) {
	current := []agentPoolEntry{
		{Key: "a/m_1", Desc: "old1", Effort: "high"},
		{Key: "a/m_2", Desc: "old2", Effort: "medium"},
	}
	inputs := []agentPoolEntryInput{
		{Entry: agentPoolEntry{Key: "a/m_1", Desc: "new1"}, HasEffort: false},
		{Entry: agentPoolEntry{Key: "a/m_2", Desc: "new2", Effort: ""}, HasEffort: true},
		{Entry: agentPoolEntry{Key: "a/m_3", Desc: "new3"}, HasEffort: false},
		{Entry: agentPoolEntry{Key: "a/m_4", Desc: "new4", Effort: "low"}, HasEffort: true},
	}
	got := resolveAgentPoolEntriesV2(inputs, current)
	want := []agentPoolEntry{
		{Key: "a/m_1", Desc: "new1", Effort: "high"},
		{Key: "a/m_2", Desc: "new2", Effort: ""},
		{Key: "a/m_3", Desc: "new3", Effort: ""},
		{Key: "a/m_4", Desc: "new4", Effort: "low"},
	}
	if !sameAgentEntries(want, got) {
		t.Fatalf("resolveAgentPoolEntriesV2 mismatch:\nwant=%+v\ngot =%+v", want, got)
	}
}

func TestCanExpressAgentPoolOrderInSinglePost(t *testing.T) {
	makeEntries := func(keys ...string) []agentPoolEntry {
		out := make([]agentPoolEntry, len(keys))
		for i, k := range keys {
			out[i] = agentPoolEntry{Key: k}
		}
		return out
	}

	cases := []struct {
		name    string
		current []agentPoolEntry
		target  []agentPoolEntry
		want    bool
	}{
		{"empty to non-empty", nil, makeEntries("a/1", "b/2"), true},
		{"non-empty to empty", makeEntries("a/1", "b/2"), nil, true},
		{"same order update", makeEntries("a/1", "b/2"), makeEntries("a/1", "b/2"), true},
		{"delete middle and append", makeEntries("a/1", "b/2", "c/3"), makeEntries("a/1", "c/3", "d/4"), true},
		{"disjoint replacement", makeEntries("a/1", "b/2"), makeEntries("x/9", "y/8"), true},
		{"swap retained keys", makeEntries("a/1", "b/2"), makeEntries("b/2", "a/1"), false},
		{"prepend new key", makeEntries("a/1", "b/2"), makeEntries("x/0", "a/1", "b/2"), false},
		{"insert between retained", makeEntries("a/1", "b/2"), makeEntries("a/1", "x/0", "b/2"), false},
	}
	for _, tc := range cases {
		if got := canExpressAgentPoolOrderInSinglePost(tc.current, tc.target); got != tc.want {
			t.Fatalf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}

func TestBuildAgentPoolPatchV2Semantics(t *testing.T) {
	currentSecondary := json.RawMessage(`{
		"models": {
			"openai/gpt_5": {"description": "old", "effort": "high", "extra_opt": true},
			"anthropic/claude_4": {"description": "coder", "effort": "medium"},
			"google/gemini_2": "fast"
		},
		"providers": ["openai", "anthropic"],
		"follow_main": true,
		"rule": "keep rule"
	}`)
	parsed := decodeAgentSecondaryModel(currentSecondary)
	state := agentConfigState{
		secondary: currentSecondary,
		parsed:    parsed,
		entries:   orderedModelEntries(parsed.Models),
		timeoutMs: 60000,
		maxSteps:  100,
	}

	// 1) Update desc (inherit effort + preserve extra_opt), clear effort on another,
	// delete third, append new key, and leave global fields untouched.
	req, err := agentPoolSetPayload(map[string]any{
		"poolVersion": float64(2),
		"revision":    "r",
		"entries": []any{
			map[string]any{"key": "openai/gpt_5", "desc": "new desc"},
			map[string]any{"key": "anthropic/claude_4", "desc": "coder", "effort": ""},
			map[string]any{"key": "deepseek/r1_v2", "desc": "reasoner", "effort": "high"},
		},
		"timeoutMs": float64(120000),
	})
	if err != nil {
		t.Fatalf("payload error: %v", err)
	}
	plan, err := buildAgentPoolPatchV2(req, state)
	if err != nil {
		t.Fatalf("buildAgentPoolPatchV2 error: %v", err)
	}
	if !plan.HasSecondaryPatch {
		t.Fatalf("expected secondary_model patch")
	}
	secStr := string(plan.SecondaryPatch)
	if strings.Contains(secStr, "default_model") || strings.Contains(secStr, "providers") || strings.Contains(secStr, "follow_main") || strings.Contains(secStr, "rule") {
		t.Fatalf("unexpected untouched/legacy fields in secondary_model patch: %s", secStr)
	}
	var secObj map[string]json.RawMessage
	if err := json.Unmarshal(plan.SecondaryPatch, &secObj); err != nil {
		t.Fatalf("unmarshal secondary patch: %v", err)
	}
	modelFields := rawJSONObjectFields(secObj["models"])
	if string(modelFields["google/gemini_2"]) != "null" {
		t.Fatalf("expected deleted model to be null, got %s", string(modelFields["google/gemini_2"]))
	}
	if !strings.Contains(string(modelFields["openai/gpt_5"]), `"effort":"high"`) ||
		!strings.Contains(string(modelFields["openai/gpt_5"]), `"extra_opt":true`) ||
		!strings.Contains(string(modelFields["openai/gpt_5"]), `"description":"new desc"`) {
		t.Fatalf("expected updated entry to keep effort and extra_opt, got %s", string(modelFields["openai/gpt_5"]))
	}
	if string(modelFields["anthropic/claude_4"]) != `"coder"` {
		t.Fatalf("expected cleared effort entry to serialize as plain description string, got %s", string(modelFields["anthropic/claude_4"]))
	}
	if string(modelFields["deepseek/r1_v2"]) != `{"description":"reasoner","effort":"high"}` {
		t.Fatalf("unexpected newly added entry: %s", string(modelFields["deepseek/r1_v2"]))
	}
	if string(plan.PostPatch["subagent"]) != `{"timeout_ms":120000}` {
		t.Fatalf("expected subagent timeout patch in same POST, got %s", string(plan.PostPatch["subagent"]))
	}
	if !sameStringSlice(plan.ExpectedProviders, []string{"openai", "anthropic"}) || !plan.ExpectedFollowMain || plan.ExpectedRule != "keep rule" {
		t.Fatalf("expected untouched global fields to remain in expected state: %+v", plan)
	}

	// 2) Clear explicit models only (entries: []) keeps global settings.
	reqClearModels, err := agentPoolSetPayload(map[string]any{
		"poolVersion": float64(2),
		"revision":    "r",
		"entries":     []any{},
	})
	if err != nil {
		t.Fatalf("clear models payload error: %v", err)
	}
	planClearModels, err := buildAgentPoolPatchV2(reqClearModels, state)
	if err != nil {
		t.Fatalf("clear models plan error: %v", err)
	}
	if string(planClearModels.SecondaryPatch) != `{"models":null}` {
		t.Fatalf("expected {\"models\":null}, got %s", string(planClearModels.SecondaryPatch))
	}
	if len(planClearModels.ExpectedEntries) != 0 || !planClearModels.ExpectedFollowMain || planClearModels.ExpectedRule != "keep rule" {
		t.Fatalf("unexpected expected state after entries:[]: %+v", planClearModels)
	}

	// 3) Clear global fields individually: providers:[], followMain:false, rule:"".
	reqClearGlobals, err := agentPoolSetPayload(map[string]any{
		"poolVersion": float64(2),
		"revision":    "r",
		"providers":   []any{},
		"followMain":  false,
		"rule":        "",
	})
	if err != nil {
		t.Fatalf("clear globals payload error: %v", err)
	}
	planClearGlobals, err := buildAgentPoolPatchV2(reqClearGlobals, state)
	if err != nil {
		t.Fatalf("clear globals plan error: %v", err)
	}
	if string(planClearGlobals.SecondaryPatch) != `{"providers":[],"follow_main":false,"rule":null}` {
		t.Fatalf("unexpected global clear patch: %s", string(planClearGlobals.SecondaryPatch))
	}

	// 4) clearPool:true emits secondary_model: null.
	reqClearPool, err := agentPoolSetPayload(map[string]any{
		"poolVersion": float64(2),
		"revision":    "r",
		"clearPool":   true,
	})
	if err != nil {
		t.Fatalf("clearPool payload error: %v", err)
	}
	planClearPool, err := buildAgentPoolPatchV2(reqClearPool, state)
	if err != nil {
		t.Fatalf("clearPool plan error: %v", err)
	}
	if string(planClearPool.PostPatch["secondary_model"]) != "null" {
		t.Fatalf("expected secondary_model: null, got %s", string(planClearPool.PostPatch["secondary_model"]))
	}

	// 5) Reordering existing models requires a single atomic rewrite.
	reqReorder, err := agentPoolSetPayload(map[string]any{
		"poolVersion": float64(2),
		"revision":    "r",
		"entries": []any{
			map[string]any{"key": "anthropic/claude_4", "desc": "coder"},
			map[string]any{"key": "openai/gpt_5", "desc": "old"},
		},
	})
	if err != nil {
		t.Fatalf("reorder payload error: %v", err)
	}
	if plan, err := buildAgentPoolPatchV2(reqReorder, state); err != nil || !plan.Reorder {
		t.Fatalf("expected order rewrite, got %v", err)
	}
}

func TestLegacyProtectionsAgainstModernData(t *testing.T) {
	currentSecondary := json.RawMessage(`{
		"models": {
			"openai/gpt_5": {"description": "old", "effort": "high", "vendor_tag": "v1"}
		},
		"providers": ["openai"],
		"follow_main": true,
		"rule": "prefer fast"
	}`)
	parsed := decodeAgentSecondaryModel(currentSecondary)
	currentEntries := orderedModelEntries(parsed.Models)

	// Legacy description update preserves effort, vendor_tag, and does not fabricate default_model.
	req, err := agentPoolSetPayload(map[string]any{
		"revision": "r",
		"entries": []any{
			map[string]any{"key": "openai/gpt_5", "desc": "updated"},
		},
	})
	if err != nil {
		t.Fatalf("legacy payload error: %v", err)
	}
	patch, expectedEntries, expectedDefault, needsReset, err := buildAgentPoolPatch(req, currentSecondary, currentEntries, "")
	if err != nil {
		t.Fatalf("legacy buildAgentPoolPatch error: %v", err)
	}
	if needsReset {
		t.Fatalf("same-order update should not require reset")
	}
	if expectedDefault != "" {
		t.Fatalf("legacy update on modern config must not fabricate defaultModel, got %q", expectedDefault)
	}
	if len(expectedEntries) != 1 || expectedEntries[0].Effort != "high" || expectedEntries[0].Desc != "updated" {
		t.Fatalf("expected effort to be inherited in legacy update, got %+v", expectedEntries)
	}
	secPatch := string(patch["secondary_model"])
	if strings.Contains(secPatch, "default_model") {
		t.Fatalf("legacy patch must not write default_model onto modern config: %s", secPatch)
	}
	if !strings.Contains(secPatch, `"effort":"high"`) || !strings.Contains(secPatch, `"vendor_tag":"v1"`) || !strings.Contains(secPatch, `"description":"updated"`) {
		t.Fatalf("legacy patch lost effort or extension field: %s", secPatch)
	}

	// Legacy TOML guard detects modern global fields (providers/follow_main/rule) and structured entries.
	if !hasModernSecondaryModelData(json.RawMessage(`{"models":{"a":"d"},"providers":["openai"]}`), nil, []agentPoolEntry{{Key: "a", Desc: "d"}}) {
		t.Fatalf("expected providers to trigger modern data guard")
	}
	if !hasModernSecondaryModelData(json.RawMessage(`{"models":{"a":"d"},"follow_main":true}`), nil, []agentPoolEntry{{Key: "a", Desc: "d"}}) {
		t.Fatalf("expected follow_main to trigger modern data guard")
	}
	if !hasModernSecondaryModelData(json.RawMessage(`{"models":{"a":"d"},"rule":"prefer cheap"}`), nil, []agentPoolEntry{{Key: "a", Desc: "d"}}) {
		t.Fatalf("expected rule to trigger modern data guard")
	}
	// Empty default values emitted by modern servers must not falsely block pure legacy pools.
	if hasModernSecondaryModelData(json.RawMessage(`{"models":{"a":"d"},"providers":[],"follow_main":false,"rule":""}`), map[string]any{
		"secondary_model": map[string]any{"models": map[string]any{"a": "d"}},
	}, []agentPoolEntry{{Key: "a", Desc: "d"}}) {
		t.Fatalf("empty zero-value global fields should not block legacy pool")
	}
}

func TestEncodeAgentModelEntryAndReadbackMatchV2(t *testing.T) {
	// Clearing effort on an entry with unknown extension fields drops effort while retaining extras.
	encoded := encodeAgentModelEntry(
		agentPoolEntry{Key: "openai/gpt_5", Desc: "fast", Effort: ""},
		json.RawMessage(`{"description":"old","effort":"high","thinking_budget":4096}`),
		true,
	)
	if string(encoded) != `{"description":"fast","thinking_budget":4096}` {
		t.Fatalf("unexpected encoded entry when clearing effort with extras: %s", string(encoded))
	}

	// Setting effort without description omits empty description key.
	encodedNoDesc := encodeAgentModelEntry(
		agentPoolEntry{Key: "openai/gpt_5", Desc: "", Effort: "medium"},
		nil,
		true,
	)
	if string(encodedNoDesc) != `{"effort":"medium"}` {
		t.Fatalf("unexpected encoded entry without description: %s", string(encodedNoDesc))
	}

	// Snapshot contract top-level JSON fields always present with expected empty values.
	snap := agentPoolSnapshot{
		PoolVersion: agentPoolVersionV2,
		Revision:    "rev",
		Entries:     []agentPoolEntry{},
		Providers:   []string{},
		FollowMain:  false,
		Rule:        "",
	}
	rawSnap, err := json.Marshal(snap)
	if err != nil {
		t.Fatalf("marshal snapshot: %v", err)
	}
	for _, want := range []string{`"poolVersion":2`, `"entries":[]`, `"providers":[]`, `"followMain":false`, `"rule":""`} {
		if !strings.Contains(string(rawSnap), want) {
			t.Fatalf("snapshot JSON missing %s: %s", want, string(rawSnap))
		}
	}

	// sameAgentPoolStateV2 rejects mismatched effort, providers order, followMain, or rule.
	req := agentPoolSetRequest{PoolVersion: agentPoolVersionV2}
	plan := agentPoolPatchV2Plan{
		ExpectedEntries:    []agentPoolEntry{{Key: "a/b_1", Desc: "d", Effort: "high"}},
		ExpectedProviders:  []string{"openai", "anthropic"},
		ExpectedFollowMain: true,
		ExpectedRule:       "r1",
		ExpectedTimeoutMs:  60000,
		ExpectedSteps:      100,
	}
	goodAfter := agentConfigState{
		entries:   []agentPoolEntry{{Key: "a/b_1", Desc: "d", Effort: "high"}},
		parsed:    agentSecondaryModel{Providers: []string{"openai", "anthropic"}, FollowMain: true, Rule: "r1"},
		timeoutMs: 60000,
		maxSteps:  100,
	}
	if !sameAgentPoolStateV2(req, plan, goodAfter) {
		t.Fatalf("expected identical readback state to match")
	}
	badEffort := goodAfter
	badEffort.entries = []agentPoolEntry{{Key: "a/b_1", Desc: "d", Effort: ""}}
	if sameAgentPoolStateV2(req, plan, badEffort) {
		t.Fatalf("expected effort mismatch to fail readback check")
	}
	badProviders := goodAfter
	badProviders.parsed.Providers = []string{"anthropic", "openai"}
	if sameAgentPoolStateV2(req, plan, badProviders) {
		t.Fatalf("expected providers order mismatch to fail readback check")
	}
}

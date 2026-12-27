package desktop

import (
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"strings"
	"testing"
)

func int64Ptr(v int64) *int64 { return &v }

func testModelRevision(m modelConfig) string {
	raw, _ := json.Marshal(m)
	return "rev:" + string(raw)
}

func assertNativeStatus(t *testing.T, err error, wantStatus int) {
	t.Helper()
	if err == nil {
		t.Fatalf("expected error with status %d, got nil", wantStatus)
	}
	var nativeErr *NativeError
	if !errors.As(err, &nativeErr) {
		t.Fatalf("expected *NativeError, got %T (%v)", err, err)
	}
	if nativeErr.Status != wantStatus {
		t.Fatalf("expected status %d, got %d (%s)", wantStatus, nativeErr.Status, nativeErr.Message)
	}
}

func allowedModelBodyKeys() map[string]bool {
	return map[string]bool{
		"model":             true,
		"max_context_size":  true,
		"display_name":      true,
		"capabilities":      true,
		"protocol":          true,
		"max_output_size":   true,
		"support_efforts":   true,
		"off_effort":        true,
		"adaptive_thinking": true,
	}
}

func TestModelBodyStrictOfficial18Schema(t *testing.T) {
	body := modelBody(modelConfig{
		Provider:         "p1",
		Model:            "m1",
		Protocol:         "anthropic",
		MaxContextSize:   200000,
		MaxOutputSize:    int64Ptr(16384),
		DisplayName:      "Model One",
		Capabilities:     []string{"image_in", "thinking"},
		SupportEfforts:   []string{"low", "high"},
		DefaultEffort:    "high",
		OffEffort:        "none",
		AdaptiveThinking: boolPtr(true),
		CustomHeaders:    map[string]string{"Authorization": "Bearer secret-token"},
		Env:              map[string]string{"API_KEY": "sk-secret"},
		Extra:            map[string]any{"unknown_field": "drop-me", "secret_key": "sk-extra"},
	})

	allowed := allowedModelBodyKeys()
	for key := range body {
		if !allowed[key] {
			t.Fatalf("unexpected key %q in official 1.8 modelBody", key)
		}
	}
	if body["protocol"] != "anthropic" {
		t.Fatalf("expected protocol preserved, got %v", body["protocol"])
	}
	if body["off_effort"] != "none" {
		t.Fatalf("expected non-empty off_effort included, got %v", body["off_effort"])
	}
	if _, hasDefault := body["default_effort"]; hasDefault {
		t.Fatalf("default_effort must never be emitted in 1.8 PUT payload")
	}
	if _, hasHeaders := body["custom_headers"]; hasHeaders {
		t.Fatalf("custom_headers must never be emitted in 1.8 modelBody")
	}
	if _, hasEnv := body["env"]; hasEnv {
		t.Fatalf("env must never be emitted in 1.8 modelBody")
	}
}

func TestPlanDirectWriteRevisionCheckAndNoCredentials(t *testing.T) {
	before := configSnapshot{
		Providers: map[string]providerConfig{
			"p1": {
				Type:          "openai_legacy",
				BaseURL:       "https://api.example.com/v1",
				DefaultModel:  "p1/m1",
				CustomHeaders: map[string]string{"X-Api-Key": "sk-header-secret"},
				Env:           map[string]string{"OPENAI_API_KEY": "sk-env-secret"},
				Extra:         map[string]any{"authorization": "Bearer top-secret", "region": "us"},
			},
		},
		Models: map[string]modelConfig{
			"p1/m1": {
				Provider:       "p1",
				Model:          "m1",
				Protocol:       "openai_responses",
				MaxContextSize: 128000,
				MaxOutputSize:  int64Ptr(8192),
				Capabilities:   []string{"tool_use", "thinking"},
				SupportEfforts: []string{"low", "high"},
				DefaultEffort:  "high",
				OffEffort:      "none",
			},
			"p1/m2": {
				Provider:         "p1",
				Model:            "m2",
				Protocol:         "anthropic",
				MaxContextSize:   200000,
				MaxOutputSize:    int64Ptr(16384),
				Capabilities:     []string{"image_in", "thinking"},
				SupportEfforts:   []string{"medium", "high"},
				AdaptiveThinking: boolPtr(true),
			},
		},
	}

	// Mismatched revision must return 409 and reject the whole batch.
	_, err := planDirectProviderModelsWrite("p1", before, []any{
		map[string]any{
			"model":            "p1/m1",
			"expectedRevision": testModelRevision(before.Models["p1/m1"]),
			"edit":             map[string]any{"capabilities": []any{"image_in", "tool_use"}},
		},
		map[string]any{
			"model":            "p1/m2",
			"expectedRevision": "rev:stale",
			"edit":             map[string]any{"max_context_size": 256000},
		},
	}, testModelRevision)
	assertNativeStatus(t, err, http.StatusConflict)

	// Matching revision succeeds, preserves sibling protocol & capabilities, and strips all old credentials.
	plan, err := planDirectProviderModelsWrite("p1", before, []any{
		map[string]any{
			"model":            "p1/m1",
			"expectedRevision": testModelRevision(before.Models["p1/m1"]),
			"edit": map[string]any{
				"capabilities": []any{"image_in", "tool_use"},
				"off_effort":   "minimal",
			},
		},
	}, testModelRevision)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	bodyJSON, _ := json.Marshal(plan.Body)
	if strings.Contains(string(bodyJSON), "secret") {
		t.Fatalf("capability edit body leaked credential: %s", string(bodyJSON))
	}
	for _, forbidden := range []string{"custom_headers", "env", "authorization", "api_key"} {
		if _, exists := plan.Body[forbidden]; exists {
			t.Fatalf("capability edit body must not echo %q", forbidden)
		}
	}

	// Verify sibling m2 retained protocol, capabilities, efforts, adaptive_thinking, max_output_size.
	m2Expected := plan.ExpectedModels["m2"]
	if m2Expected.Protocol != "anthropic" {
		t.Fatalf("expected sibling protocol preserved, got %q", m2Expected.Protocol)
	}
	if !sameCapabilitySet(m2Expected.Capabilities, []string{"image_in", "thinking"}) {
		t.Fatalf("expected sibling capabilities preserved, got %v", m2Expected.Capabilities)
	}
	if m2Expected.AdaptiveThinking == nil || !*m2Expected.AdaptiveThinking {
		t.Fatalf("expected sibling adaptive_thinking preserved")
	}

	// Verify edited m1 kept default_effort & protocol and updated off_effort.
	m1Expected := plan.ExpectedModels["m1"]
	if m1Expected.Protocol != "openai_responses" {
		t.Fatalf("expected edited model protocol preserved, got %q", m1Expected.Protocol)
	}
	if m1Expected.DefaultEffort != "high" {
		t.Fatalf("expected unchanged default_effort preserved, got %q", m1Expected.DefaultEffort)
	}
	if m1Expected.OffEffort != "minimal" {
		t.Fatalf("expected off_effort updated to minimal, got %q", m1Expected.OffEffort)
	}
}

func TestPlanDirectWriteRejectsUnwritableAndIllegalEdits(t *testing.T) {
	before := configSnapshot{
		Providers: map[string]providerConfig{
			"p1": {Type: "openai_legacy"},
		},
		Models: map[string]modelConfig{
			"p1/m1": {
				Provider:       "p1",
				Model:          "m1",
				MaxContextSize: 128000,
				Capabilities:   []string{"thinking"},
				SupportEfforts: []string{"low", "high"},
				DefaultEffort:  "high",
				OffEffort:      "none",
			},
			"p1/m2": {
				Provider:       "p1",
				Model:          "m2",
				MaxContextSize: 128000,
				Capabilities:   []string{"tool_use"},
			},
		},
	}

	cases := []struct {
		name  string
		items []any
	}{
		{
			name: "write default_effort",
			items: []any{map[string]any{
				"model": "p1/m2",
				"edit":  map[string]any{"thinking": "toggle", "support_efforts": []any{"low"}, "default_effort": "low"},
			}},
		},
		{
			name: "clear default_effort explicitly",
			items: []any{map[string]any{
				"model": "p1/m1",
				"edit":  map[string]any{"default_effort": ""},
			}},
		},
		{
			name: "disable thinking with existing default_effort",
			items: []any{map[string]any{
				"model": "p1/m1",
				"edit":  map[string]any{"thinking": "none"},
			}},
		},
		{
			name: "remove active default_effort from support_efforts",
			items: []any{map[string]any{
				"model": "p1/m1",
				"edit":  map[string]any{"support_efforts": []any{"low"}},
			}},
		},
		{
			name: "clear off_effort",
			items: []any{map[string]any{
				"model": "p1/m1",
				"edit":  map[string]any{"off_effort": ""},
			}},
		},
		{
			name: "adaptive_thinking with always_thinking",
			items: []any{map[string]any{
				"model": "p1/m2",
				"edit":  map[string]any{"thinking": "always", "adaptive_thinking": true},
			}},
		},
		{
			name: "adaptive_thinking with thinking none",
			items: []any{map[string]any{
				"model": "p1/m2",
				"edit":  map[string]any{"thinking": "none", "adaptive_thinking": true},
			}},
		},
		{
			name: "support_efforts with thinking none",
			items: []any{map[string]any{
				"model": "p1/m2",
				"edit":  map[string]any{"thinking": "none", "support_efforts": []any{"high"}},
			}},
		},
		{
			name: "max_output_size exceeds max_context_size",
			items: []any{map[string]any{
				"model": "p1/m2",
				"edit":  map[string]any{"max_context_size": 32000, "max_output_size": 64000},
			}},
		},
		{
			name: "atomic batch rejects when second item is invalid",
			items: []any{
				map[string]any{
					"model": "p1/m2",
					"edit":  map[string]any{"capabilities": []any{"image_in"}},
				},
				map[string]any{
					"model": "p1/m1",
					"edit":  map[string]any{"off_effort": ""},
				},
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if _, err := planDirectProviderModelsWrite("p1", before, tc.items, testModelRevision); err == nil {
				t.Fatalf("expected error for %s, got nil", tc.name)
			}
		})
	}
}

func TestAliasAmbiguityRejectedAndSingleAliasProtected(t *testing.T) {
	ambiguous := configSnapshot{
		Providers: map[string]providerConfig{"p1": {Type: "openai_legacy"}},
		Models: map[string]modelConfig{
			"p1/gpt-4o": {Provider: "p1", Model: "gpt-4o", MaxContextSize: 128000},
			"p1/fast":   {Provider: "p1", Model: "gpt-4o", MaxContextSize: 128000, Capabilities: []string{"thinking"}},
			"p1/claude": {Provider: "p1", Model: "claude", MaxContextSize: 200000},
		},
	}

	// Direct edit on sibling must reject because PUT would clobber duplicate alias p1/fast.
	_, err := planDirectProviderModelsWrite("p1", ambiguous, []any{
		map[string]any{"model": "p1/claude", "edit": map[string]any{"capabilities": []any{"image_in"}}},
	}, testModelRevision)
	assertNativeStatus(t, err, http.StatusConflict)

	// Official form save must also reject ambiguous alias group.
	_, err = planOfficialProviderFormWrite("p1", ambiguous, map[string]any{
		"type":   "openai_legacy",
		"models": []any{map[string]any{"model": "claude", "max_context_size": 200000}},
	}, parseOfficialFormOpeningState(map[string]any{}), false)
	assertNativeStatus(t, err, http.StatusConflict)

	// Unambiguous single alias is matched and protected cleanly.
	singleAlias := configSnapshot{
		Providers: map[string]providerConfig{"p1": {Type: "openai_legacy", DefaultModel: "my-fast"}},
		Models: map[string]modelConfig{
			"my-fast": {
				Provider:       "p1",
				Model:          "gpt-4o",
				Protocol:       "openai_responses",
				MaxContextSize: 128000,
				MaxOutputSize:  int64Ptr(16384),
				Capabilities:   []string{"thinking"},
				SupportEfforts: []string{"low", "high"},
			},
			"p1/claude": {
				Provider:       "p1",
				Model:          "claude",
				Protocol:       "anthropic",
				MaxContextSize: 200000,
			},
		},
	}

	plan, err := planDirectProviderModelsWrite("p1", singleAlias, []any{
		map[string]any{
			"model": "p1/claude",
			"edit":  map[string]any{"capabilities": []any{"image_in"}},
		},
	}, testModelRevision)
	if err != nil {
		t.Fatalf("unexpected error for unambiguous single alias: %v", err)
	}
	if plan.ExpectedModels["gpt-4o"].Protocol != "openai_responses" {
		t.Fatalf("expected alias protocol preserved, got %q", plan.ExpectedModels["gpt-4o"].Protocol)
	}
	if plan.Body["default_model"] != "gpt-4o" {
		t.Fatalf("expected default_model resolved via alias to gpt-4o, got %v", plan.Body["default_model"])
	}
}

func TestOfficialFormOpeningPreservesNewModelsKeepsExplicitDeletesAndConnectionIntent(t *testing.T) {
	before := configSnapshot{
		Providers: map[string]providerConfig{
			"p1": {Type: "openai_legacy", BaseURL: "https://old.example.com/v1"},
		},
		Models: map[string]modelConfig{
			"p1/kept": {
				Provider:         "p1",
				Model:            "kept",
				Protocol:         "openai_responses",
				MaxContextSize:   128000,
				MaxOutputSize:    int64Ptr(8192),
				Capabilities:     []string{"image_in", "thinking"},
				SupportEfforts:   []string{"low", "high"},
				AdaptiveThinking: boolPtr(true),
				DefaultEffort:    "high",
				OffEffort:        "none",
			},
			"p1/deleted": {
				Provider:       "p1",
				Model:          "deleted",
				MaxContextSize: 64000,
			},
			"p1/concurrent-new": {
				Provider:       "p1",
				Model:          "concurrent-new",
				Protocol:       "anthropic",
				MaxContextSize: 200000,
				MaxOutputSize:  int64Ptr(16384),
				Capabilities:   []string{"tool_use", "thinking"},
				SupportEfforts: []string{"medium"},
			},
		},
	}

	// Old window saw "kept" and "deleted" (not "concurrent-new").
	opening := parseOfficialFormOpeningState(map[string]any{
		"kept": map[string]any{
			"raw": map[string]any{
				"max_context_size": 128000,
				"capabilities":     []any{"image_in"},
			},
		},
		"deleted": map[string]any{
			"raw": map[string]any{
				"max_context_size": 64000,
				"capabilities":     []any{},
			},
		},
	})

	// Form submits native connection edits + edited "kept" (omitting protocol/max_output_size/efforts/adaptive/off_effort)
	// + deletes "deleted" + does not mention "concurrent-new".
	rawPayload := map[string]any{
		"type":           "openai_legacy",
		"base_url":       "https://new.example.com/v1",
		"api_key":        "sk-user-new-key",
		"custom_headers": map[string]any{"X-Custom": "user-value"},
		"models": []any{
			map[string]any{
				"model":            "kept",
				"max_context_size": 128000,
				"capabilities":     []any{"image_in", "video_in"},
			},
		},
	}

	plan, err := planOfficialProviderFormWrite("p1", before, rawPayload, opening, false)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}

	// Native connection editing intent must be untouched.
	if plan.Payload["base_url"] != "https://new.example.com/v1" || plan.Payload["api_key"] != "sk-user-new-key" {
		t.Fatalf("native connection fields were altered: %v", plan.Payload)
	}
	if _, hasHeaders := plan.Payload["custom_headers"]; !hasHeaders {
		t.Fatalf("native custom_headers were stripped")
	}

	// Explicit deletion must be preserved.
	if !slices.Contains(plan.DeletedModelIDs, "deleted") {
		t.Fatalf("expected deleted in DeletedModelIDs, got %v", plan.DeletedModelIDs)
	}
	if _, exists := plan.ExpectedModels["deleted"]; exists {
		t.Fatalf("explicitly deleted model must not be re-added")
	}

	// Unmentioned concurrently added model must be preserved with its protocol & capabilities.
	concurrent, ok := plan.ExpectedModels["concurrent-new"]
	if !ok {
		t.Fatalf("unmentioned new model concurrent-new was lost")
	}
	if concurrent.Protocol != "anthropic" || !sameCapabilitySet(concurrent.Capabilities, []string{"tool_use", "thinking"}) {
		t.Fatalf("concurrent-new lost protocol/capabilities: %+v", concurrent)
	}

	// Kept model must merge video_in + keep server's thinking, protocol, max_output_size, efforts, adaptive, off_effort.
	kept := plan.ExpectedModels["kept"]
	if kept.Protocol != "openai_responses" {
		t.Fatalf("kept model lost protocol: %q", kept.Protocol)
	}
	if kept.MaxOutputSize == nil || *kept.MaxOutputSize != 8192 {
		t.Fatalf("kept model lost max_output_size: %v", kept.MaxOutputSize)
	}
	if !sameCapabilitySet(kept.Capabilities, []string{"image_in", "video_in", "thinking"}) {
		t.Fatalf("kept model capabilities mismatch: %v", kept.Capabilities)
	}
	if kept.OffEffort != "none" || kept.DefaultEffort != "high" {
		t.Fatalf("kept model effort metadata lost: default=%q off=%q", kept.DefaultEffort, kept.OffEffort)
	}

	// Wire payload models must strictly conform to 1.8 schema (no default_effort).
	allowed := allowedModelBodyKeys()
	wireModels := plan.Payload["models"].([]any)
	if len(wireModels) != 2 {
		t.Fatalf("expected 2 wire models (kept + concurrent-new), got %d", len(wireModels))
	}
	for _, raw := range wireModels {
		item := raw.(map[string]any)
		for key := range item {
			if !allowed[key] {
				t.Fatalf("unexpected non-schema key %q in form wire model %v", key, item["model"])
			}
		}
	}
}

func TestModelLimitsPreserveOptionalProtocolSetting(t *testing.T) {
	for _, mode := range []string{"toggle", "always", "none"} {
		for _, flag := range []*bool{nil, boolPtr(false), boolPtr(true)} {
			if flag != nil && *flag && mode != "toggle" {
				continue // An explicitly enabled legacy setting requires a toggleable model.
			}
			base := modelConfig{MaxContextSize: 8192, AdaptiveThinking: flag}
			if mode == "toggle" {
				base.Capabilities = []string{"thinking"}
			} else if mode == "always" {
				base.Capabilities = []string{"always_thinking"}
			}
			direct := mergeModel(base, ModelEdit{Thinking: mode, MaxContextSize: 16384})
			opening := &officialFormModelOpening{Raw: snapshotFromModelConfig(base)}
			form, err := mergeOfficialFormExistingModel("team", "m", map[string]any{
				"model": "m", "max_context_size": float64(16384),
			}, base, opening, false)
			if err != nil {
				t.Fatal(err)
			}
			for path, got := range map[string]modelConfig{"direct": direct, "form": form} {
				if got.MaxContextSize != 16384 || !sameOptionalBool(got.AdaptiveThinking, flag) {
					t.Errorf("%s changed the protocol setting for %s or lost the new limit: %+v", path, mode, got)
				}
			}
		}
	}
}

func TestOfficialFormEmptyOpeningPreservesConcurrentModel(t *testing.T) {
	before := configSnapshot{
		Providers: map[string]providerConfig{"p1": {Type: "openai_legacy"}},
		Models: map[string]modelConfig{
			"p1/added-later": {
				Provider:       "p1",
				Model:          "added-later",
				Protocol:       "anthropic",
				MaxContextSize: 128000,
			},
		},
	}

	// Empty map opening ({}) means provider had 0 models when the form opened.
	plan, err := planOfficialProviderFormWrite("p1", before, map[string]any{
		"type":   "openai_legacy",
		"models": []any{map[string]any{"model": "from-form", "max_context_size": 64000}},
	}, parseOfficialFormOpeningState(map[string]any{}), false)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if _, ok := plan.ExpectedModels["added-later"]; !ok {
		t.Fatalf("expected concurrently added model preserved under empty opening")
	}
	if _, ok := plan.ExpectedModels["from-form"]; !ok {
		t.Fatalf("expected form model included")
	}
}

func TestOfficialFormRejectsUnwritableFieldsAndConflicts(t *testing.T) {
	before := configSnapshot{
		Providers: map[string]providerConfig{"p1": {Type: "openai_legacy"}},
		Models: map[string]modelConfig{
			"p1/m1": {
				Provider:       "p1",
				Model:          "m1",
				Protocol:       "anthropic",
				MaxContextSize: 128000,
				Capabilities:   []string{"thinking"},
				SupportEfforts: []string{"low", "high"},
				DefaultEffort:  "high",
				OffEffort:      "none",
			},
		},
	}

	opening := parseOfficialFormOpeningState(map[string]any{
		"m1": map[string]any{
			"raw": map[string]any{
				"max_context_size": 128000,
				"protocol":         "openai_legacy",
				"capabilities":     []any{"thinking"},
				"support_efforts":  []any{"low", "high"},
				"default_effort":   "high",
				"off_effort":       "none",
			},
		},
	})

	// Clearing off_effort is unwritable.
	_, err := planOfficialProviderFormWrite("p1", before, map[string]any{
		"type": "openai_legacy",
		"models": []any{map[string]any{
			"model":            "m1",
			"max_context_size": 128000,
			"off_effort":       "",
		}},
	}, opening, false)
	assertNativeStatus(t, err, http.StatusBadRequest)

	// Modifying default_effort is unwritable.
	_, err = planOfficialProviderFormWrite("p1", before, map[string]any{
		"type": "openai_legacy",
		"models": []any{map[string]any{
			"model":            "m1",
			"max_context_size": 128000,
			"default_effort":   "low",
		}},
	}, opening, false)
	assertNativeStatus(t, err, http.StatusBadRequest)

	// Concurrent protocol conflict returns 409.
	_, err = planOfficialProviderFormWrite("p1", before, map[string]any{
		"type": "openai_legacy",
		"models": []any{map[string]any{
			"model":            "m1",
			"max_context_size": 128000,
			"protocol":         "openai_responses",
		}},
	}, opening, false)
	assertNativeStatus(t, err, http.StatusConflict)
}

func TestVerifyProviderModelsReadbackRealStateWithoutSecrets(t *testing.T) {
	expected := map[string]modelConfig{
		"m1": {
			Provider:       "p1",
			Model:          "m1",
			Protocol:       "openai_responses",
			MaxContextSize: 128000,
			MaxOutputSize:  int64Ptr(8192),
			Capabilities:   []string{"image_in", "thinking"},
			SupportEfforts: []string{"low", "high"},
		},
		"m2": {
			Provider:       "p1",
			Model:          "m2",
			Protocol:       "anthropic",
			MaxContextSize: 200000,
			Capabilities:   []string{"tool_use"},
		},
	}

	// Simulate server dropping m1's protocol & m2 completely, while keeping secrets in config.
	after := configSnapshot{
		Providers: map[string]providerConfig{
			"p1": {
				Type:          "openai_legacy",
				BaseURL:       "https://api.example.com/v1",
				CustomHeaders: map[string]string{"Authorization": "Bearer super-secret-hdr"},
				Env:           map[string]string{"API_KEY": "sk-super-secret-env"},
			},
		},
		Models: map[string]modelConfig{
			"p1/m1": {
				Provider:       "p1",
				Model:          "m1",
				Protocol:       "", // silently dropped by server
				MaxContextSize: 128000,
				MaxOutputSize:  int64Ptr(8192),
				Capabilities:   []string{"image_in", "thinking"},
				SupportEfforts: []string{"low", "high"},
				CustomHeaders:  map[string]string{"X-Secret": "sk-model-secret"},
				Env:            map[string]string{"TOKEN": "tok-model-secret"},
			},
			"p1/deleted": {
				Provider:       "p1",
				Model:          "deleted",
				MaxContextSize: 64000,
			},
		},
	}

	err := verifyProviderModelsReadback("p1", expected, []string{"deleted"}, after)
	if err == nil {
		t.Fatalf("expected readback verification error, got nil")
	}

	var readbackErr *ProviderReadbackError
	if !errors.As(err, &readbackErr) {
		t.Fatalf("expected *ProviderReadbackError, got %T", err)
	}
	var nativeErr *NativeError
	if !errors.As(err, &nativeErr) {
		t.Fatalf("expected *ProviderReadbackError to unwrap to *NativeError")
	}

	if !slices.Contains(readbackErr.MissingModels, "m2") {
		t.Fatalf("expected missing model m2 reported, got %v", readbackErr.MissingModels)
	}
	if !slices.Contains(readbackErr.ExtraModels, "deleted") {
		t.Fatalf("expected undeleted model reported in ExtraModels, got %v", readbackErr.ExtraModels)
	}
	if !slices.Contains(readbackErr.Mismatches["m1"], "protocol") {
		t.Fatalf("expected protocol mismatch for m1, got %v", readbackErr.Mismatches)
	}
	if _, hasActualM1 := readbackErr.ActualModels["p1/m1"]; !hasActualM1 {
		t.Fatalf("expected sanitized real state for p1/m1 in ActualModels")
	}

	// Verify ZERO secrets appear in error text or sanitized actual payloads.
	allOutput := readbackErr.Error() + " " + string(readbackErr.ActualProvider)
	for _, raw := range readbackErr.ActualModels {
		allOutput += " " + string(raw)
	}
	for _, leaked := range []string{"super-secret-hdr", "sk-super-secret-env", "sk-model-secret", "tok-model-secret", "custom_headers", "customHeaders"} {
		if strings.Contains(allOutput, leaked) {
			t.Fatalf("readback error leaked secret or credential key %q: %s", leaked, allOutput)
		}
	}
}

func TestSanitizeProviderPutResponseStripsAllCredentials(t *testing.T) {
	raw := json.RawMessage(`{
		"api_key": "sk-top",
		"provider": {
			"type": "openai_legacy",
			"api_key": "sk-nested",
			"oauth": {"access_token": "tok-1"},
			"custom_headers": {"Authorization": "Bearer abc"},
			"env": {"SECRET": "xyz"},
			"base_url": "https://api.example.com"
		},
		"models": {
			"p1/token": {"model": "token", "max_context_size": 128000, "env": {"K": "secret-val"}}
		}
	}`)
	sanitized := sanitizeProviderPutResponse(raw)
	encoded, err := json.Marshal(sanitized)
	if err != nil {
		t.Fatalf("marshal failed: %v", err)
	}
	text := string(encoded)
	for _, secret := range []string{"sk-top", "sk-nested", "tok-1", "Bearer abc", "xyz", "secret-val", "custom_headers", "oauth"} {
		if strings.Contains(text, secret) {
			t.Fatalf("sanitized PUT response leaked %q: %s", secret, text)
		}
	}
	if !strings.Contains(text, `"p1/token"`) {
		t.Fatalf("identity map model key p1/token should be preserved: %s", text)
	}
}

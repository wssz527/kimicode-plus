package extbridge

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"reflect"
	"runtime"
	"testing"
)

func TestCommitSettingsProtectsPACAndLiveListener(t *testing.T) {
	for _, profile := range []Profile{KimiCodeProfile(), KimiWorkProfile()} {
		t.Run(profile.AppID, func(t *testing.T) {
			ctx := context.Background()
			dir := t.TempDir()
			silent := false
			var pac string
			var restoreErr error
			var mixed bool
			changes := 0
			m := NewManager(Options{
				Profile: profile, StateDir: dir, SharedLeasePath: filepath.Join(dir, "lease.json"), SilentSysProxy: &silent,
				VerifyTrust: func(context.Context, string, []byte, string) (bool, error) { return true, nil },
				InspectSysProxy: func(context.Context, int) SystemProxyStatus {
					if mixed {
						return SystemProxyStatus{Supported: true, Active: true, OwnService: true, ConfiguredURL: pac, SiblingOwner: &SiblingOwnerStatus{AppID: profile.Siblings[0].AppID}}
					}
					return SystemProxyStatus{Supported: true, ConfiguredURL: pac}
				},
				ProbeSiblingAlive: func(context.Context, string, int) bool { return true },
				ApplySysProxy:     func(_ context.Context, _, u string) error { changes++; pac = u; return nil },
				RestoreSysProxy: func(context.Context, string, int) error {
					changes++
					if restoreErr == nil {
						pac = ""
					}
					return restoreErr
				},
			})
			defer m.Close()
			stored := profile.DefaultConfig()
			cfg := stored
			cfg.Enabled = true
			cfg.Port = pickFreePort(t)
			edit := func(c Config) error {
				_, err := m.CommitSettings(ctx, c, SaveSettings, func() (func() error, error) {
					before := stored
					stored = c
					return func() error { stored = before; return nil }, nil
				})
				return err
			}
			if err := edit(cfg); err != nil || !profile.IsOurPACURL(pac, cfg.Port) {
				t.Fatalf("enable: %v %q", err, pac)
			}
			prev := cfg
			cfg.Port = pickFreePort(t)
			mixed = true
			if err := edit(cfg); err == nil || err.Error() != "sysproxy_owner_changed" || !reflect.DeepEqual(stored, prev) || m.ListenPort() != prev.Port || changes != 1 {
				t.Fatalf("mixed port edit: err=%v stored=%+v listener=%d", err, stored, m.ListenPort())
			}
			mixed = false
			writeErr := errors.New("store conflict")
			_, err := m.CommitSettings(ctx, cfg, EnableOrDisable, func() (func() error, error) { return nil, writeErr })
			if !errors.Is(err, writeErr) || changes != 1 || m.ListenPort() != prev.Port || !profile.IsOurPACURL(pac, prev.Port) {
				t.Fatalf("failed write changed live state: %v %q %d", err, pac, m.ListenPort())
			}
			if err := edit(cfg); err != nil || !profile.IsOurPACURL(pac, cfg.Port) {
				t.Fatalf("port edit: %v %q", err, pac)
			}
			prev = cfg
			cfg.AutoSystemProxy = false
			restoreErr = errors.New("sysproxy_restore_cancelled")
			if err := edit(cfg); !errors.Is(err, restoreErr) || !reflect.DeepEqual(stored, prev) || !reflect.DeepEqual(m.currentConfig(), prev) || !profile.IsOurPACURL(pac, prev.Port) {
				t.Fatalf("cancel failed: %v %q", err, pac)
			}
			off := prev
			off.Enabled = false
			if _, err := m.OneClickTakeover(ctx, off); !errors.Is(err, restoreErr) || m.ListenPort() != prev.Port || !reflect.DeepEqual(m.currentConfig(), prev) {
				t.Fatalf("cancelled shutdown broke live PAC: %v %q", err, pac)
			}
			restoreErr = nil
			if err := edit(cfg); err != nil || pac != "" {
				t.Fatalf("restore: %v %q", err, pac)
			}
			sibling := KimiWorkProfile()
			if profile.AppID == sibling.AppID {
				sibling = KimiCodeProfile()
			}
			for _, other := range []string{fmt.Sprintf("http://127.0.0.1:%d%s", sibling.DefaultPort, sibling.CanonicalPACPath), "https://example.org/proxy.pac"} {
				pac = other
				before := changes
				cfg.AutoSystemProxy = true
				if err := edit(cfg); err != nil {
					t.Fatal(err)
				}
				cfg.AutoSystemProxy = false
				if err := edit(cfg); err != nil || pac != other || changes != before {
					t.Fatalf("disturbed %s: %v %s", other, err, pac)
				}
			}
		})
	}
}

func TestConcurrentPACChangeDoesNotStealLease(t *testing.T) {
	if runtime.GOOS != "windows" && runtime.GOOS != "darwin" {
		t.Skip("no native system proxy")
	}
	opts := Options{SharedLeasePath: filepath.Join(t.TempDir(), "lease.json")}
	a, b := NewManager(opts), NewManager(opts)
	release, err := a.lockPAC()
	if err != nil {
		t.Fatal(err)
	}
	if unlock, err := b.lockPAC(); err == nil {
		unlock()
		release()
		t.Fatal("second writer entered while first owned the lease")
	}
	release()
	unlock, err := b.lockPAC()
	if err != nil {
		t.Fatal(err)
	}
	unlock()
}

// Both apps listen on real loopback ports but share only a simulated system
// proxy. Startup, stale views and teardown must leave the other owner intact.
func TestTwoManagersShareOneProxy(t *testing.T) {
	for _, first := range []Profile{KimiCodeProfile(), KimiWorkProfile()} {
		t.Run(first.AppID, func(t *testing.T) {
			second := KimiWorkProfile()
			if first.AppID == second.AppID {
				second = KimiCodeProfile()
			}
			ctx := context.Background()
			lease := filepath.Join(t.TempDir(), "lease.json")
			silent := true
			pac := ""
			writes := 0
			start := func(profile Profile) *Manager {
				m := NewManager(Options{
					StateDir: t.TempDir(), Profile: profile, SharedLeasePath: lease, SilentSysProxy: &silent,
					InspectSysProxy: func(context.Context, int) SystemProxyStatus {
						return SystemProxyStatus{Supported: true, ConfiguredURL: pac}
					},
					ApplySysProxy:     func(_ context.Context, _, u string) error { writes++; pac = u; return nil },
					RestoreSysProxy:   func(context.Context, string, int) error { writes++; pac = ""; return nil },
					VerifyTrust:       func(context.Context, string, []byte, string) (bool, error) { return true, nil },
					ProbeSiblingAlive: func(context.Context, string, int) bool { return true },
				})
				t.Cleanup(func() { _ = m.Close() })
				cfg := profile.DefaultConfig()
				cfg.Port = pickFreePort(t)
				cfg.Enabled = true
				if err := m.Configure(cfg); err != nil {
					t.Fatal(err)
				}
				m.SyncSilentSystemProxy(ctx)
				return m
			}
			a, b := start(first), start(second)
			if writes != 1 || !first.IsOurPACURL(pac, a.ListenPort()) {
				t.Fatalf("startup contention: %q writes=%d", pac, writes)
			}
			if _, err := b.ApplySystemProxy(ctx); err == nil {
				t.Fatal("stale recovery seized proxy")
			}
			if _, err := b.CommitSettings(ctx, b.currentConfig(), EnableOrDisable, func() (func() error, error) { t.Fatal("stale edit persisted"); return nil, nil }); err == nil {
				t.Fatal("stale edit succeeded")
			}
			if _, err := b.OneClickTakeover(ctx, b.currentConfig()); err != nil {
				t.Fatal(err)
			}
			a.SyncSilentSystemProxy(ctx)
			if err := a.Close(); err != nil {
				t.Fatal(err)
			}
			current, ok := ReadSharedLease(lease)
			if writes != 2 || !second.IsOurPACURL(pac, b.ListenPort()) || !ok || current.Owner == nil || current.Owner.AppID != second.AppID {
				t.Fatalf("old owner disturbed handover: %q %+v", pac, current)
			}
			if err := b.Close(); err != nil || writes != 3 || pac != "" {
				t.Fatalf("final restore %q %d %v", pac, writes, err)
			}
		})
	}
}

func TestFilterInjectedModelsRespectsSyncMode(t *testing.T) {
	all := []GatewayModel{
		{ID: "managed:kimi-code", DisplayName: "Kimi Code", IsKimiCode: true},
		{ID: "openai/gpt-5", DisplayName: "GPT-5"},
		{ID: "anthropic/claude", DisplayName: "Claude"},
	}

	gotAll := filterInjectedModels(all, Config{ModelSyncMode: ModelSyncAll, SelectedModelIDs: []string{"openai/gpt-5"}})
	if len(gotAll) != 3 {
		t.Fatalf("ModelSyncAll should include all models, got %d", len(gotAll))
	}

	gotSelected := filterInjectedModels(all, Config{ModelSyncMode: ModelSyncSelected, SelectedModelIDs: []string{"anthropic/claude", "managed:kimi-code"}})
	if len(gotSelected) != 2 || gotSelected[0].ID != "managed:kimi-code" || gotSelected[1].ID != "anthropic/claude" {
		t.Fatalf("ModelSyncSelected mismatch: %+v", gotSelected)
	}

	gotEmpty := filterInjectedModels(all, Config{ModelSyncMode: ModelSyncSelected})
	if len(gotEmpty) != 0 {
		t.Fatalf("empty ModelSyncSelected should inject 0 models, got %d", len(gotEmpty))
	}

	norm := NormalizeConfig(Config{ModelSyncMode: "SELECTED", SelectedModelIDs: []string{" a ", "", "a", "b"}})
	if norm.ModelSyncMode != ModelSyncSelected || !reflect.DeepEqual(norm.SelectedModelIDs, []string{"a", "b"}) {
		t.Fatalf("unexpected normalized config: %+v", norm)
	}
}

func TestMergeInjectedModelsOrderingAndHideOfficial(t *testing.T) {
	m := NewManager(Options{
		Profile: KimiCodeProfile(),
		ListModels: func(context.Context) []GatewayModel {
			return []GatewayModel{
				{ID: "managed:kimi-code", DisplayName: "Kimi Code", IsKimiCode: true},
				{ID: "openai/gpt-5", DisplayName: "GPT-5"},
			}
		},
	})
	makeDoc := func() map[string]any {
		return map[string]any{
			"default_model_id": "k3.1-pro",
			"cacheTtlSeconds":  300,
			"data": []any{
				map[string]any{"id": "k3.1-pro", "display_name": "K3.1 Pro"},
				map[string]any{"id": "k2.8", "display_name": "Kimi K2.8"},
			},
			"more_models": []any{
				map[string]any{"id": "k2-legacy", "display_name": "Kimi K2"},
			},
			"moreModels": []any{
				map[string]any{"id": "k2-legacy-camel", "display_name": "Kimi K2 Camel"},
			},
		}
	}
	idsOf := func(doc map[string]any) []string {
		items, _ := doc["data"].([]any)
		out := make([]string, 0, len(items))
		for _, raw := range items {
			if obj, _ := raw.(map[string]any); obj != nil {
				if id, _ := obj["id"].(string); id != "" {
					out = append(out, id)
				}
			}
		}
		return out
	}

	// Default: all official models (data + more_models/moreModels) first, imported kcp/ models cleanly after them.
	docShown := makeDoc()
	m.mergeInjectedModels(context.Background(), docShown, Config{InjectModels: true, ModelSyncMode: ModelSyncAll})
	wantShown := []string{"k3.1-pro", "k2.8", "k2-legacy", "k2-legacy-camel", "kcp/managed:kimi-code", "kcp/openai/gpt-5"}
	if got := idsOf(docShown); !reflect.DeepEqual(got, wantShown) {
		t.Fatalf("default model order = %v, want %v", got, wantShown)
	}
	if docShown["default_model_id"] != "k3.1-pro" {
		t.Fatalf("default_model_id changed unexpectedly: %v", docShown["default_model_id"])
	}
	if _, hasCamel := docShown["cacheTtlSeconds"]; hasCamel {
		t.Fatalf("expected camelCase cacheTtlSeconds stripped, still present: %v", docShown["cacheTtlSeconds"])
	}
	if docShown["cache_ttl_seconds"] != extensionModelsCacheTTLSeconds {
		t.Fatalf("cache_ttl_seconds = %v, want %d", docShown["cache_ttl_seconds"], extensionModelsCacheTTLSeconds)
	}
	if _, ok := docShown["more_models"]; ok {
		t.Fatalf("expected official more_models folded before imported models, not left trailing")
	}
	if _, ok := docShown["moreModels"]; ok {
		t.Fatalf("expected official moreModels folded before imported models, not left trailing")
	}

	// HideOfficialModels: only imported models remain, official more_models/moreModels removed, default_model_id moves to a valid kcp/ model.
	docHidden := makeDoc()
	m.mergeInjectedModels(context.Background(), docHidden, Config{InjectModels: true, HideOfficialModels: true, ModelSyncMode: ModelSyncAll})
	wantHidden := []string{"kcp/managed:kimi-code", "kcp/openai/gpt-5"}
	if got := idsOf(docHidden); !reflect.DeepEqual(got, wantHidden) {
		t.Fatalf("hidden official models = %v, want %v", got, wantHidden)
	}
	if docHidden["default_model_id"] != "kcp/managed:kimi-code" {
		t.Fatalf("hidden default_model_id = %v, want kcp/managed:kimi-code", docHidden["default_model_id"])
	}
	if _, ok := docHidden["more_models"]; ok {
		t.Fatalf("expected more_models deleted when HideOfficialModels=true")
	}
	if _, ok := docHidden["moreModels"]; ok {
		t.Fatalf("expected moreModels deleted when HideOfficialModels=true")
	}
	if _, hasCamel := docHidden["cacheTtlSeconds"]; hasCamel {
		t.Fatalf("expected cacheTtlSeconds deleted when HideOfficialModels=true")
	}
	if docHidden["cache_ttl_seconds"] != extensionModelsCacheTTLSeconds {
		t.Fatalf("cache_ttl_seconds = %v, want %d", docHidden["cache_ttl_seconds"], extensionModelsCacheTTLSeconds)
	}

	// HideOfficialModels with 0 injected models safely keeps official models instead of emptying dropdown.
	docFallback := makeDoc()
	m.mergeInjectedModels(context.Background(), docFallback, Config{InjectModels: true, HideOfficialModels: true, ModelSyncMode: ModelSyncSelected})
	wantFallback := []string{"k3.1-pro", "k2.8"}
	if got := idsOf(docFallback); !reflect.DeepEqual(got, wantFallback) {
		t.Fatalf("empty selection fallback = %v, want %v", got, wantFallback)
	}
	if _, hasCamel := docFallback["cacheTtlSeconds"]; hasCamel {
		t.Fatalf("expected cacheTtlSeconds stripped even on empty-selection fallback")
	}
}

func TestHandleModelsStripsValidatorsAndReflectsHideToggleFromUpstreamCache(t *testing.T) {
	upstreamCalls := 0
	var seenIfNoneMatch string
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		upstreamCalls++
		seenIfNoneMatch = r.Header.Get("If-None-Match")
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("ETag", `"upstream-v1"`)
		w.Header().Set("Last-Modified", "Thu, 01 Jan 2026 00:00:00 GMT")
		if reqOrigin := r.Header.Get("Origin"); reqOrigin != "" {
			w.Header().Set("Access-Control-Allow-Origin", reqOrigin)
		}
		_, _ = w.Write([]byte(`{"object":"list","default_model_id":"k3.1-pro","cacheTtlSeconds":300,"data":[{"id":"k3.1-pro","display_name":"K3.1 Pro"}],"more_models":[{"id":"k2-old","display_name":"K2 Old"}]}`))
	}))
	defer upstream.Close()

	m := NewManager(Options{
		Profile:      KimiCodeProfile(),
		TargetOrigin: upstream.URL,
		ListModels: func(context.Context) []GatewayModel {
			return []GatewayModel{
				{ID: "openai/gpt-5", DisplayName: "GPT-5"},
			}
		},
	})

	callModels := func(cfg Config, origin string) (http.Header, map[string]any) {
		req := httptest.NewRequest(http.MethodGet, "https://agent-gw.kimi.com/coding/v1/models", nil)
		req.Header.Set("Authorization", "Bearer test-token")
		req.Header.Set("X-Language", "zh-CN")
		req.Header.Set("If-None-Match", `"upstream-v1"`)
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		rec := httptest.NewRecorder()
		m.handleModels(rec, req, cfg, m.modelsConfigRev.Load())
		if rec.Code != http.StatusOK {
			t.Fatalf("handleModels status = %d, body = %s", rec.Code, rec.Body.String())
		}
		var doc map[string]any
		if err := json.Unmarshal(rec.Body.Bytes(), &doc); err != nil {
			t.Fatalf("decode response: %v", err)
		}
		return rec.Header(), doc
	}

	chromeOrigin := "chrome-extension://chrome-origin-aaa"
	edgeOrigin := "chrome-extension://edge-origin-bbb"

	h1, doc1 := callModels(Config{InjectModels: true, HideOfficialModels: false, ModelSyncMode: ModelSyncAll}, chromeOrigin)
	if seenIfNoneMatch != "" {
		t.Fatalf("If-None-Match leaked to upstream: %q", seenIfNoneMatch)
	}
	if h1.Get("ETag") != "" || h1.Get("Last-Modified") != "" {
		t.Fatalf("stale HTTP validators leaked to client: ETag=%q Last-Modified=%q", h1.Get("ETag"), h1.Get("Last-Modified"))
	}
	if h1.Get("Access-Control-Allow-Origin") != chromeOrigin {
		t.Fatalf("h1 CORS origin = %q, want %q", h1.Get("Access-Control-Allow-Origin"), chromeOrigin)
	}
	if _, hasCamel := doc1["cacheTtlSeconds"]; hasCamel {
		t.Fatalf("cacheTtlSeconds leaked to client: %v", doc1["cacheTtlSeconds"])
	}
	if got := doc1["cache_ttl_seconds"]; got != float64(extensionModelsCacheTTLSeconds) {
		t.Fatalf("cache_ttl_seconds = %v, want %d", got, extensionModelsCacheTTLSeconds)
	}
	data1, _ := doc1["data"].([]any)
	if len(data1) != 3 {
		t.Fatalf("expected 3 models (official data + more_models before kcp/) when HideOfficialModels=false, got %d: %v", len(data1), data1)
	}
	if _, hasMore := doc1["more_models"]; hasMore {
		t.Fatalf("expected more_models folded before imported models when HideOfficialModels=false")
	}

	// Second call from a different browser extension origin with HideOfficialModels=true
	// must reuse upstream cache, emit its OWN CORS origin, and strip official models.
	h2, doc2 := callModels(Config{InjectModels: true, HideOfficialModels: true, ModelSyncMode: ModelSyncAll}, edgeOrigin)
	if upstreamCalls != 1 {
		t.Fatalf("expected upstream cache hit (1 upstream call), got %d", upstreamCalls)
	}
	if h2.Get("Access-Control-Allow-Origin") != edgeOrigin {
		t.Fatalf("h2 CORS origin leaked cached origin: got %q, want %q", h2.Get("Access-Control-Allow-Origin"), edgeOrigin)
	}
	data2, _ := doc2["data"].([]any)
	if len(data2) != 1 {
		t.Fatalf("expected only 1 imported model when HideOfficialModels=true, got %d: %v", len(data2), data2)
	}
	if first, _ := data2[0].(map[string]any); first["id"] != "kcp/openai/gpt-5" {
		t.Fatalf("remaining model id = %v, want kcp/openai/gpt-5", first["id"])
	}
	if _, hasMore := doc2["more_models"]; hasMore {
		t.Fatalf("expected more_models removed when HideOfficialModels=true")
	}
	if doc2["default_model_id"] != "kcp/openai/gpt-5" {
		t.Fatalf("default_model_id = %v, want kcp/openai/gpt-5", doc2["default_model_id"])
	}
	st := m.Status(context.Background())
	if st.ModelsSyncedAt == 0 || st.ModelsSyncedRev != st.ModelsConfigRev {
		t.Fatalf("expected synced status after handleModels, got rev=%d syncedRev=%d syncedAt=%d", st.ModelsConfigRev, st.ModelsSyncedRev, st.ModelsSyncedAt)
	}

	// Third call with InjectModels=false keeps official models intact while STILL enforcing 5s TTL.
	_, doc3 := callModels(Config{InjectModels: false, HideOfficialModels: true, ModelSyncMode: ModelSyncAll}, edgeOrigin)
	if data3, _ := doc3["data"].([]any); len(data3) != 1 {
		t.Fatalf("expected 1 official model when InjectModels=false, got %d: %v", len(data3), data3)
	} else if first, _ := data3[0].(map[string]any); first["id"] != "k3.1-pro" {
		t.Fatalf("InjectModels=false first model = %v, want k3.1-pro", first["id"])
	}
	if _, hasCamel := doc3["cacheTtlSeconds"]; hasCamel {
		t.Fatalf("InjectModels=false leaked cacheTtlSeconds")
	}
	if got := doc3["cache_ttl_seconds"]; got != float64(extensionModelsCacheTTLSeconds) {
		t.Fatalf("InjectModels=false cache_ttl_seconds = %v, want %d", got, extensionModelsCacheTTLSeconds)
	}
}

func TestModelsSyncRevisionAdvancesOnCatalogChangeAndResetsOnDisable(t *testing.T) {
	syncedCh := make(chan struct{}, 2)
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"object":"list","default_model_id":"k3.1-pro","data":[{"id":"k3.1-pro","display_name":"K3.1 Pro"}]}`))
	}))
	defer upstream.Close()

	dir := t.TempDir()
	port := pickFreePort(t)
	m := NewManager(Options{
		Profile:         KimiCodeProfile(),
		StateDir:        dir,
		TargetOrigin:    upstream.URL,
		SharedLeasePath: filepath.Join(dir, "lease.json"),
		VerifyTrust:     func(context.Context, string, []byte, string) (bool, error) { return true, nil },
		InspectSysProxy: func(context.Context, int) SystemProxyStatus { return SystemProxyStatus{Supported: true} },
		ListModels: func(context.Context) []GatewayModel {
			return []GatewayModel{{ID: "openai/gpt-5", DisplayName: "GPT-5"}}
		},
		OnModelsSynced: func() {
			select {
			case syncedCh <- struct{}{}:
			default:
			}
		},
	})
	defer m.Close()

	cfg := KimiCodeProfile().DefaultConfig()
	cfg.Enabled = true
	cfg.Port = port
	if err := m.Configure(cfg); err != nil {
		t.Fatalf("Configure enable: %v", err)
	}
	st0 := m.Status(context.Background())
	if st0.ModelsSyncedAt != 0 || st0.ModelsSyncedRev != 0 || st0.ModelsConfigRev < 2 {
		t.Fatalf("initial sync status = %+v", st0)
	}

	req := httptest.NewRequest(http.MethodGet, "https://agent-gw.kimi.com/coding/v1/models", nil)
	req.Header.Set("Authorization", "Bearer tok")
	req.Header.Set("X-Language", "zh-CN")
	rec := httptest.NewRecorder()
	m.handleModels(rec, req, cfg, m.modelsConfigRev.Load())
	<-syncedCh

	st1 := m.Status(context.Background())
	if st1.ModelsSyncedAt == 0 || st1.ModelsSyncedRev != st1.ModelsConfigRev {
		t.Fatalf("post-sync status = %+v", st1)
	}

	// Toggling HideOfficialModels advances ModelsConfigRev past ModelsSyncedRev.
	cfg.HideOfficialModels = true
	if err := m.Configure(cfg); err != nil {
		t.Fatalf("Configure hide: %v", err)
	}
	st2 := m.Status(context.Background())
	if st2.ModelsConfigRev <= st2.ModelsSyncedRev || st2.ModelsSyncedAt == 0 {
		t.Fatalf("expected pending sync after HideOfficialModels toggle, got %+v", st2)
	}

	// Disabling clears ModelsSyncedAt/ModelsSyncedRev so next enable starts fresh.
	cfg.Enabled = false
	if err := m.Configure(cfg); err != nil {
		t.Fatalf("Configure disable: %v", err)
	}
	st3 := m.Status(context.Background())
	if st3.ModelsSyncedAt != 0 || st3.ModelsSyncedRev != 0 {
		t.Fatalf("expected sync state reset on disable, got %+v", st3)
	}
}

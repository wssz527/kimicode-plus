package desktop

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"net/http"
)

// Hash the public editable projection only. Headers, credentials and provider
// endpoints never enter a revision returned to a plugin.
func modelRevision(m modelConfig) string {
	m.DisplayName = effectiveModelDisplayName(m)
	m.Env = nil
	m.CustomHeaders = nil
	m.Extra = nil
	b, err := json.Marshal(m)
	if err != nil {
		return ""
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:])
}

var errProviderRegistry = &NativeError{Status: http.StatusForbidden, Code: "PROVIDER_REGISTRY_READONLY", Message: "此模型由官方注册表管理，模型能力只读。"}

// /config omits registry membership. Only the collection is needed. Never
// fetch individual credential-bearing provider details for this check.
func (s *NativeService) providerAccess(ctx context.Context, origin string) (map[string]bool, error) {
	raw, err := s.kap.RequestPinnedOrigin(ctx, origin, http.MethodGet, "/providers", nil)
	if err != nil {
		return nil, err
	}
	var result struct {
		Items []struct {
			ID       string          `json:"id"`
			Registry json.RawMessage `json:"registry"`
		} `json:"items"`
	}
	invalid := errors.New("无法核实供应商来源，请刷新后重试")
	if json.Unmarshal(raw, &result) != nil || result.Items == nil {
		return nil, invalid
	}
	writable := make(map[string]bool, len(result.Items))
	for _, row := range result.Items {
		if _, duplicate := writable[row.ID]; row.ID == "" || duplicate {
			return nil, invalid
		}
		writable[row.ID] = !isManagedProvider(row.ID) && (len(row.Registry) == 0 || string(row.Registry) == "null")
	}
	return writable, nil
}

func (s *NativeService) checkProviderWritable(ctx context.Context, origin, providerID string) error {
	access, err := s.providerAccess(ctx, origin)
	if err != nil {
		return err
	}
	ok, present := access[providerID]
	if !present {
		return errors.New("供应商已变更，请刷新后重试")
	}
	if !ok {
		return errProviderRegistry
	}
	return nil
}

// Keep the extra collection request out of session startup and fast pickers.
func (s *NativeService) editableModels(ctx context.Context) ([]NativeModel, error) {
	origin, _, err := s.kap.endpoint()
	if err != nil {
		return nil, err
	}
	raw, err := s.kap.RequestPinnedOrigin(ctx, origin, http.MethodGet, "/config", nil)
	if err != nil {
		return nil, err
	}
	items, err := nativeModelCatalog(raw, true)
	if err != nil || len(items) == 0 {
		return items, err
	}
	access, _ := s.providerAccess(ctx, origin)
	for i := range items {
		writable, known := access[items[i].Provider]
		items[i].Readonly = items[i].Revision == "" || !writable
		if !known || items[i].Revision == "" {
			items[i].ReadonlyReason = "暂时无法核实模型来源或配置，请刷新后重试。"
		}
	}
	return items, nil
}

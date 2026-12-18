package desktop

import (
	"context"
	"net/http"
	"strings"

	"enhancedkimi/internal/desktop/extproto"
	"enhancedkimi/internal/extbridge"
)

func (s *NativeService) extBridgeHTTPClient() *http.Client {
	s.extBridgeMu.Lock()
	defer s.extBridgeMu.Unlock()
	if s.extBridgeClient != nil {
		return s.extBridgeClient
	}
	if s.extBridgeDefaultClient != nil {
		return s.extBridgeDefaultClient
	}
	client, tr := extproto.NewHTTPClient(s.extBridgeListenPort)
	s.extBridgeDefaultTransport = tr
	s.extBridgeDefaultClient = client
	return s.extBridgeDefaultClient
}

// serveExtBridgeChat accepts an OpenAI Chat Completions HTTP request from
// internal/extbridge and forwards it through internal/desktop/extproto across
// openai / anthropic / responses / gemini upstreams.
func (s *NativeService) serveExtBridgeChat(w http.ResponseWriter, r *http.Request, modelKey string) {
	handler := extproto.Handler{
		HTTPClient:   s.extBridgeHTTPClient,
		MaxBodyBytes: extbridge.MaxChatBodyBytes,
		ResolveTarget: func(ctx context.Context, key string) (extproto.Target, error) {
			t, err := s.extBridgeResolveTarget(ctx, key)
			if err != nil {
				return extproto.Target{}, err
			}
			return extproto.Target{
				ModelKey:      t.ModelKey,
				ProviderID:    t.ProviderID,
				UpstreamModel: t.UpstreamModel,
				Protocol:      t.Protocol,
				BaseURL:       t.BaseURL,
				Secret:        t.Secret,
				CustomHeaders: t.CustomHeaders,
				Model: extproto.ModelSpec{
					MaxOutputSize:    t.Model.MaxOutputSize,
					AdaptiveThinking: t.Model.AdaptiveThinking,
				},
				IsManagedKimi: t.IsManagedKimi,
			}, nil
		},
		RefreshManagedToken: func(ctx context.Context, currentSecret string) (string, bool) {
			if s.kap == nil {
				return "", false
			}
			_, _, _ = s.readOfficialUserInfo(ctx)
			refreshed, ok := s.resolveCodeUsageCredential(ctx)
			if !ok {
				return "", false
			}
			secret := strings.TrimSpace(refreshed.Secret)
			if secret == "" || secret == currentSecret {
				return "", false
			}
			return secret, true
		},
	}
	handler.ServeChat(w, r, modelKey)
}

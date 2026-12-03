package security

import (
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHostUIAndTaskWatchPermissions(t *testing.T) {
	cases := []struct {
		method string
		path   string
		want   string
	}{
		{http.MethodGet, "/enhance/v1/host-ui/status", "update:read"},
		{http.MethodPost, "/enhance/v1/host-ui/check", "update:write"},
		{http.MethodPost, "/enhance/v1/host-ui/apply", "update:write"},
		{http.MethodPost, "/enhance/v1/host-ui/reset", "update:write"},
		{http.MethodPost, "/enhance/v1/desktop/actions/hostui.status", "update:read"},
		{http.MethodPost, "/enhance/v1/desktop/actions/hostui.check", "update:write"},
		{http.MethodPost, "/enhance/v1/desktop/actions/hostui.apply", "update:write"},
		{http.MethodPost, "/enhance/v1/desktop/actions/hostui.reset", "update:write"},
		{http.MethodPost, "/enhance/v1/desktop/actions/tasks.watch", "tasks:read"},
		{http.MethodPost, "/enhance/v1/desktop/actions/tasks.unwatch", "tasks:read"},
	}
	for _, tc := range cases {
		req := httptest.NewRequest(tc.method, tc.path, nil)
		if got := permission(req); got != tc.want {
			t.Errorf("%s %s: permission=%q want %q", tc.method, tc.path, got, tc.want)
		}
	}
}

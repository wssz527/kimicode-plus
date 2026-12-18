package server

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"enhancedkimi/internal/desktop"
	"enhancedkimi/internal/plugins"
)

// pluginCore adapts this App's NativeService to the narrow interface the plugin
// host needs. Two things differ from the native service and are bridged here: the
// event page type and error translation. Keeping both in the adapter means the
// plugin package never imports desktop and desktop never imports plugins.
//
// The native service implements the plural session actions directly
// (`sessions.list/view/create/send`), so this adapter does not rename them:
// translating in two places would let the public contract and the accepted
// action drift apart again.
type pluginCore struct {
	service *desktop.NativeService
}

func (c pluginCore) Action(ctx context.Context, action string, payload json.RawMessage) (any, error) {
	if c.service == nil {
		return nil, &plugins.Error{Status: http.StatusServiceUnavailable, Code: "PLUGIN_CORE_UNAVAILABLE", Message: "核心服务尚未就绪，无法执行该动作"}
	}
	value, err := c.service.Action(ctx, action, payload)
	if err == nil {
		return value, nil
	}
	return nil, translateNativeError(action, err)
}

func translateNativeError(action string, err error) error {
	// Only return known bridge codes. OS errors can contain private URLs or paths.
	if strings.HasPrefix(action, "extbridge.") {
		switch code := err.Error(); code {
		case "sysproxy_owner_changed":
			return &plugins.Error{Status: http.StatusConflict, Code: code, Message: "系统分流已由另一款应用接管。请刷新后再切回，旧版浏览器扩展桥接插件请先更新至 1.0.2 或以上。"}
		case "sysproxy_read_failed",
			"sysproxy_busy",
			"ext_bridge_rollback_failed",
			"cert_install_cancelled",
			"cert_install_failed",
			"cert_uninstall_cancelled",
			"cert_uninstall_failed",
			"cert_trust_unsupported_platform",
			"cert_not_trusted",
			"sysproxy_apply_cancelled",
			"sysproxy_apply_failed",
			"sysproxy_restore_cancelled",
			"sysproxy_restore_failed",
			"sysproxy_conflict_pac",
			"sysproxy_no_network_service",
			"sysproxy_unsupported_platform",
			"ext_bridge_port_in_use",
			"invalid_ext_bridge_port",
			"ext_bridge_not_running",
			"ext_bridge_unavailable":
			return &plugins.Error{Status: http.StatusConflict, Code: code, Message: code}
		}
	}
	var native *desktop.NativeError
	if errors.As(err, &native) && native != nil {
		status := native.Status
		if status < 400 || status > 599 {
			status = http.StatusConflict
		}
		code := strings.TrimSpace(native.Code)
		if code == "" {
			code = "NATIVE_ACTION"
		}
		message := strings.TrimSpace(native.Message)
		if message == "" {
			message = strings.TrimSpace(err.Error())
		}
		if message == "" {
			message = action + " 执行失败"
		}
		return &plugins.Error{Status: status, Code: code, Message: message}
	}
	return err
}

func (c pluginCore) Events() plugins.EventSource { return pluginEvents{bus: c.service.Events()} }

func (c pluginCore) WatchActive(kind, sessionID, agentID, taskID string) bool {
	return c.service.WatchActive(kind, sessionID, agentID, taskID)
}

// WatchGen reports the replay generation of the given subscription so the plugin
// host can release watch leases that belong to the exact generation the official
// side rejected, rather than any live entry a newer caller re-subscribed.
func (c pluginCore) WatchGen(kind, sessionID, agentID, taskID string) uint64 {
	return c.service.WatchGen(kind, sessionID, agentID, taskID)
}

type pluginEvents struct {
	bus *desktop.EventBus
}

func (e pluginEvents) Poll(ctx context.Context, after int64, scopes []string, wait time.Duration) (plugins.EventPage, error) {
	page := e.bus.Poll(ctx, after, scopes, wait)
	out := plugins.EventPage{Events: make([]plugins.Event, 0, len(page.Events)), Next: page.Next, Reset: page.Reset, BootID: page.BootID}
	for _, event := range page.Events {
		out.Events = append(out.Events, plugins.Event{Sequence: event.Sequence, Scope: event.Scope, Value: event.Value})
	}
	return out, nil
}

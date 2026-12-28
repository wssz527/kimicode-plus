package plugins

import (
	"errors"
	"fmt"
	"net"
	"net/url"
	"regexp"
	"sort"
	"strings"
)

// Capability names from the v1 manifest. The spelling is part of the public
// plugin contract, so it is fixed here rather than derived per caller.
const (
	CapMetricsRead   = "metrics:read"
	CapSessionsRead  = "sessions:read"
	CapSessionsSend  = "sessions:send"
	CapConfigRead    = "config:read"
	CapConfigWrite   = "config:write"
	CapUISidebar     = "ui:sidebar"
	CapUISettings    = "ui:settings"
	CapUIThinking    = "ui:thinking"
	CapUIMessage     = "ui:message"
	CapStorage       = "storage"
	capNetPrefix     = "net:"
	capCredentialPre = "credentials:"

	// CapNetHTTPS is the broad network grant: any host, but only over TLS. It
	// exists for plugins whose remote service is chosen by the user after install
	// (an OpenAI-compatible endpoint), so the host cannot be listed in the
	// manifest. The address guard in netguard.go still refuses loopback, private
	// and metadata answers, and a literal address receives no exception.
	CapNetHTTPS = "net:https"

	// API v2 capabilities require verified installed content. Local installs
	// additionally require explicit consent to the privilege.
	CapUIEntry         = "ui:entry"
	CapUISidebarNav    = "ui:sidebar-nav"
	CapUIMainArea      = "ui:main-area"
	CapUIRightPanel    = "ui:right-panel"
	CapUILayout        = "ui:layout"
	CapSessionsApprove = "sessions:approve"
	CapSessionsAbort   = "sessions:abort"
	CapSessionsHistory = "sessions:history"
	CapSessionsMedia   = "sessions:media"
	CapAttachments     = "attachments"
	CapBrowserView     = "browser:view"
	CapPlannerRun      = "planner:run"
	CapHandoff         = "handoff"
	CapModelsReadV2    = "models:read"
	CapCommands        = "commands"
	CapScheduleManage  = "schedule:manage"
	CapScheduleSummary = "schedule:summary"

	// Capabilities introduced after v0.2.14. They are declared in manifest files
	// and signed catalogs only; the v0.2.14 client must never see them in the
	// legacy `plugins` array (see IsLegacyV0214Capabilities).
	CapUIFloating        = "ui:floating"
	CapUISettingsSlot    = "ui:settings-slot"
	CapUIComposerToolbar = "ui:composer-toolbar"
	CapUIProviderForm    = "ui:provider-form"
	CapRecoveryManage    = "recovery:manage"
	CapAccountsRead      = "accounts:read"
	CapAccountsManage    = "accounts:manage"
	CapMCPProbe          = "mcp:probe"
	CapAutomationManage  = "automation:manage"
	CapAutomationHold    = "automation:hold"
	CapConfigAgentWrite  = "config:agent:write"
	CapModelsWrite       = "models:write"
	CapStorageBlob       = "storage:blob"
	CapUIHUD             = "ui:hud"
	CapWorkspaceRead     = "workspace:read"
	CapExtBridgeManage   = "extbridge:manage"
)

// privilegedCapabilities is the closed set of v2 high-privilege capabilities.
// Membership is what the core checks at grant and action time; a name that is
// not here is an ordinary v1 capability and keeps its old consent path.
var privilegedCapabilities = []string{
	CapUIEntry, CapUISidebarNav, CapUIMainArea, CapUIRightPanel, CapUILayout,
	CapSessionsApprove, CapSessionsAbort, CapSessionsHistory, CapSessionsMedia,
	CapAttachments, CapBrowserView, CapPlannerRun, CapHandoff, CapModelsReadV2, CapCommands,
	CapScheduleManage,
	CapUIFloating, CapUISettingsSlot, CapUIComposerToolbar, CapUIProviderForm, CapRecoveryManage,
	CapAccountsRead, CapAccountsManage, CapMCPProbe, CapAutomationManage, CapAutomationHold, CapScheduleSummary,
	CapConfigAgentWrite, CapModelsWrite, CapStorageBlob, CapUIHUD, CapWorkspaceRead, CapExtBridgeManage,
}

// legacyV0214CapabilitySet is the frozen capability vocabulary the v0.2.14
// client shipped with. The release CLI checks catalog entries against this set,
// not against the running core's ParseCapabilities, so a capability added in a
// later core always lands in extendedPlugins no matter which core builds the
// release.
var legacyV0214CapabilitySet = []string{
	CapMetricsRead, CapSessionsRead, CapSessionsSend, CapConfigRead, CapConfigWrite,
	CapUISidebar, CapUISettings, CapUIThinking, CapUIMessage, CapStorage, CapNetHTTPS,
	CapUIEntry, CapUISidebarNav, CapUIMainArea, CapUIRightPanel, CapUILayout,
	CapSessionsApprove, CapSessionsAbort, CapSessionsHistory,
	CapAttachments, CapBrowserView, CapPlannerRun, CapHandoff, CapModelsReadV2, CapCommands,
	CapScheduleManage,
}

// IsLegacyV0214Capabilities reports whether a capability list fits inside the
// frozen v0.2.14 vocabulary (plus the parameterised net:/credentials: forms,
// which every version parses). The release CLI uses it to split catalog entries
// between the legacy `plugins` array and `extendedPlugins`, so an old client
// never receives a capability name it cannot parse.
func IsLegacyV0214Capabilities(caps []string) bool {
	for _, raw := range caps {
		name := strings.TrimSpace(raw)
		if name == "" {
			return false
		}
		if strings.HasPrefix(name, capNetPrefix) || strings.HasPrefix(name, capCredentialPre) {
			if _, err := ParseCapabilities([]string{name}); err != nil {
				return false
			}
			continue
		}
		if !contains(legacyV0214CapabilitySet, name) {
			return false
		}
	}
	return true
}

// RequiresPrivilege reports whether a capability requires v2 integrity checks.
func RequiresPrivilege(name string) bool { return contains(privilegedCapabilities, name) }

func privilegedNames(names []string) []string {
	var privileged []string
	for _, name := range names {
		if RequiresPrivilege(name) {
			privileged = append(privileged, name)
		}
	}
	return privileged
}

func (g Grants) hasPrivileged() bool {
	for _, name := range privilegedCapabilities {
		if g.Has(name) {
			return true
		}
	}
	return false
}

// fixedCapabilities is every capability with no parameter. Anything else must
// carry a parameter behind a documented prefix.
var fixedCapabilities = append([]string{
	CapMetricsRead, CapSessionsRead, CapSessionsSend, CapConfigRead, CapConfigWrite,
	CapUISidebar, CapUISettings, CapUIThinking, CapUIMessage, CapStorage, CapNetHTTPS,
}, privilegedCapabilities...)

var (
	netHostPattern      = regexp.MustCompile(`^(\*\.)?[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$`)
	netHostLocalPattern = regexp.MustCompile(`^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`)
	credentialPattern   = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`)
	// netHostNumericPattern matches anything that only looks like an address: a
	// bare number, a short group count, or 0x/octal notation. Go's resolver would
	// happily turn those into an IP, so a host that matches this and is not the
	// canonical dotted form is refused instead of being read as a name.
	netHostNumericPattern = regexp.MustCompile(`^[0-9a-fx.]+$`)
)

// parseNetHost validates one `net:` host entry. A canonical IP literal is
// accepted and normalised so what the user approved is exactly what the dialer
// connects to; a non-canonical numeric form is refused, because "0x7f000001",
// "2130706433" and "127.1" all resolve to loopback while looking like names.
func parseNetHost(host string) (string, error) {
	host = strings.ToLower(strings.TrimSpace(host))
	if host == "" {
		return "", errors.New("net: 后必须写明主机名")
	}
	// Literals first: an IPv6 address contains colons that the name grammar
	// rejects, so the character check below must not run before this.
	if literal, ok := canonicalIP(host); ok {
		return literal, nil
	}
	if strings.ContainsAny(host, "/:@ \t\n?#") {
		return "", fmt.Errorf("net:%s 只能包含主机名，不含协议、端口或路径", host)
	}
	if strings.HasPrefix(host, "*.") {
		// A wildcard only makes sense over a name: there is no subdomain of an
		// address, and accepting one would let `*.127.0.0.1` read as a scope.
		base := strings.TrimPrefix(host, "*.")
		if _, isLiteral := canonicalIP(base); isLiteral {
			return "", fmt.Errorf("net:%s 不能在 IP 地址上使用通配符", host)
		}
		if netHostNumericPattern.MatchString(base) {
			return "", fmt.Errorf("net:%s 不是规范域名", host)
		}
		if !netHostPattern.MatchString(host) {
			return "", fmt.Errorf("net:%s 不是有效主机名", host)
		}
		return host, nil
	}
	if netHostNumericPattern.MatchString(host) {
		return "", fmt.Errorf("net:%s 不是规范 IP 字面量；数字、缩写或十六进制形式不接受，请写完整的点分地址", host)
	}
	if !netHostPattern.MatchString(host) && !netHostLocalPattern.MatchString(host) {
		return "", fmt.Errorf("net:%s 不是有效主机名", host)
	}
	if !strings.Contains(host, ".") && host != "localhost" {
		return "", fmt.Errorf("net:%s 是单标签主机名；只接受 localhost 或完整域名", host)
	}
	return host, nil
}

// canonicalIP reports whether host is a dotted IP literal and returns its
// canonical form. net.ParseIP accepts exactly the standard notations, so a value
// it rejects is not a literal at all.
func canonicalIP(host string) (string, bool) {
	ip := net.ParseIP(host)
	if ip == nil {
		return "", false
	}
	if ipv4 := ip.To4(); ipv4 != nil {
		return ipv4.String(), true
	}
	// IPv6 literals arrive without brackets from url.Hostname; keep the canonical
	// compressed form so grants and dials compare the same string.
	return ip.String(), true
}

// Grants is a parsed capability list. The zero value grants nothing, so a
// missing or unreadable grant always denies rather than allows.
type Grants struct {
	fixed       map[string]bool
	hosts       []string
	credentials []string
}

// ParseCapabilities validates a manifest capability list. Duplicates are
// rejected because a repeated entry is a declaration mistake, and an unknown
// name is rejected because silently ignoring it would under-grant without the
// plugin author noticing.
func ParseCapabilities(names []string) (Grants, error) {
	grants := Grants{fixed: make(map[string]bool)}
	if len(names) > 64 {
		return grants, errors.New("capabilities 最多 64 项")
	}
	seen := make(map[string]bool, len(names))
	for _, raw := range names {
		name := strings.TrimSpace(raw)
		if name == "" {
			return grants, errors.New("capabilities 含空项")
		}
		if seen[name] {
			return grants, fmt.Errorf("capability %q 重复", name)
		}
		seen[name] = true
		switch {
		case contains(fixedCapabilities, name):
			grants.fixed[name] = true
		case strings.HasPrefix(name, capNetPrefix):
			host, err := parseNetHost(strings.TrimPrefix(name, capNetPrefix))
			if err != nil {
				return grants, err
			}
			grants.hosts = append(grants.hosts, host)
		case strings.HasPrefix(name, capCredentialPre):
			credential := strings.TrimPrefix(name, capCredentialPre)
			if !credentialPattern.MatchString(credential) {
				return grants, fmt.Errorf("capability %q 凭据名无效", name)
			}
			grants.credentials = append(grants.credentials, credential)
		default:
			return grants, fmt.Errorf("未知 capability %q", name)
		}
	}
	sort.Strings(grants.hosts)
	sort.Strings(grants.credentials)
	return grants, nil
}

// Has reports a parameterless capability.
func (g Grants) Has(name string) bool { return g.fixed[name] }

// AllowsHost reports whether a URL host is covered. A "*." entry matches any
// single-label-deep subdomain, never the bare domain, so consent for
// "*.example.com" does not silently include "example.com".
func (g Grants) AllowsHost(host string) bool {
	host = strings.ToLower(strings.TrimSpace(host))
	if host == "" {
		return false
	}
	for _, allowed := range g.hosts {
		if allowed == host {
			return true
		}
		if strings.HasPrefix(allowed, "*.") {
			suffix := strings.TrimPrefix(allowed, "*.")
			if strings.HasSuffix(host, "."+suffix) && strings.Count(host, ".") == strings.Count(suffix, ".")+1 {
				return true
			}
		}
	}
	return false
}

// AllowsCredential reports whether a credential name was declared.
func (g Grants) AllowsCredential(name string) bool {
	for _, allowed := range g.credentials {
		if allowed == name {
			return true
		}
	}
	return false
}

// Hosts and Credentials return copies, so a caller cannot widen a stored grant
// by mutating what it received.
func (g Grants) Hosts() []string { return append([]string(nil), g.hosts...) }

func (g Grants) Credentials() []string { return append([]string(nil), g.credentials...) }

// Names rebuilds the canonical capability list for display and storage.
func (g Grants) Names() []string {
	names := make([]string, 0, len(g.fixed)+len(g.hosts)+len(g.credentials))
	for name := range g.fixed {
		names = append(names, name)
	}
	for _, host := range g.hosts {
		names = append(names, capNetPrefix+host)
	}
	for _, credential := range g.credentials {
		names = append(names, capCredentialPre+credential)
	}
	sort.Strings(names)
	return names
}

// AllowsSlot reports whether a UI mount point was granted.
func (g Grants) AllowsSlot(slot string) bool {
	return g.fixed["ui:"+slot]
}

// actionCapability is the single source of truth for plugin API authorization.
// An action that is not in this table cannot be called at all: the default is
// denial, so adding an action without its capability fails closed.
var actionCapability = map[string]string{
	"cache.summary":    CapMetricsRead,
	"cache.sessions":   CapMetricsRead,
	"cache.history":    CapMetricsRead,
	"cache.turns":      CapMetricsRead,
	"quota.balances":   CapMetricsRead,
	"cache.retention":  CapMetricsRead,
	"cache.receipts":   CapMetricsRead,
	"sessions.list":    CapSessionsRead,
	"sessions.view":    CapSessionsRead,
	"sessions.diff":    CapSessionsRead,
	"sessions.open":    CapSessionsRead,
	"sessions.watch":   CapSessionsRead,
	"sessions.unwatch": CapSessionsRead,
	"sessions.send":    CapSessionsSend,
	"sessions.create":  CapSessionsSend,
	"config.get":       CapConfigRead,
	"config.save":      CapConfigWrite,
	"storage.get":      CapStorage,
	"storage.set":      CapStorage,
	"storage.delete":   CapStorage,
	"storage.list":     CapStorage,
	"storage.lease":    CapStorage,
	"storage.cas":      CapStorage,
	"ui.popout":        CapUIRightPanel,

	// v2 actions. The privilege gate is applied separately in runAction, so a
	// tampered stored grant cannot turn one of these on by itself.
	"sessions.approve":      CapSessionsApprove,
	"sessions.abort":        CapSessionsAbort,
	"sessions.history":      CapSessionsHistory,
	"sessions.contextMedia": CapSessionsMedia,
	"sessions.mediaImage":   CapSessionsMedia,
	"attachments.stage":     CapAttachments,
	"attachments.release":   CapAttachments,
	"attachments.send":      CapAttachments,
	"browser.open":          CapBrowserView,
	"browser.navigate":      CapBrowserView,
	"browser.back":          CapBrowserView,
	"browser.forward":       CapBrowserView,
	"browser.reload":        CapBrowserView,
	"browser.openExternal":  CapBrowserView,
	"browser.bounds":        CapBrowserView,
	"browser.visible":       CapBrowserView,
	"browser.extract":       CapBrowserView,
	"browser.close":         CapBrowserView,
	"browser.adapter":       CapBrowserView,
	"planner.threads":       CapPlannerRun,
	"planner.models":        CapPlannerRun,
	"planner.create":        CapPlannerRun,
	"planner.get":           CapPlannerRun,
	"planner.configure":     CapPlannerRun,
	"planner.rename":        CapPlannerRun,
	"planner.send":          CapPlannerRun,
	"planner.retry":         CapPlannerRun,
	"planner.stop":          CapPlannerRun,
	"planner.approve":       CapPlannerRun,
	"planner.delete":        CapPlannerRun,
	"handoff.preview":       CapHandoff,
	"handoff.commit":        CapHandoff,
	"models.list":           CapModelsReadV2,
	"commands.register":     CapCommands,
	"commands.invoke":       CapCommands,
	"commands.unregister":   CapCommands,
	"commands.list":         CapCommands,
	"schedule.summary":      CapScheduleSummary,
	"schedule.status":       CapScheduleManage,
	"schedule.list":         CapScheduleManage,
	"schedule.save":         CapScheduleManage,
	"schedule.delete":       CapScheduleManage,
	"schedule.toggle":       CapScheduleManage,
	"schedule.runNow":       CapScheduleManage,
	"schedule.runs":         CapScheduleManage,
	"schedule.markRead":     CapScheduleManage,
	"schedule.markAllRead":  CapScheduleManage,
	"schedule.prefs":        CapScheduleManage,
	"schedule.checkGit":     CapScheduleManage,
	"schedule.archiveRun":   CapScheduleManage,

	// Post-v0.2.14 actions.
	"sessions.prompts":              CapSessionsRead,
	"sessions.wait":                 CapSessionsRead,
	"sessions.continue":             CapSessionsSend,
	"tools.list":                    CapSessionsRead,
	"mcp.servers":                   CapSessionsRead,
	"mcp.test":                      CapMCPProbe,
	"tasks.list":                    CapSessionsRead,
	"tasks.watch":                   CapSessionsRead,
	"tasks.unwatch":                 CapSessionsRead,
	"tasks.stop":                    CapSessionsAbort,
	"recovery.get":                  CapMetricsRead,
	"recovery.check":                CapRecoveryManage,
	"recovery.watch":                CapRecoveryManage,
	"recovery.unwatch":              CapRecoveryManage,
	"accounts.list":                 CapAccountsRead,
	"accounts.refreshQuotas":        CapAccountsRead,
	"accounts.switchPreflight":      CapAccountsManage,
	"accounts.switch":               CapAccountsManage,
	"accounts.cancelPending":        CapAccountsManage,
	"accounts.saveCurrent":          CapAccountsManage,
	"accounts.beginAdd":             CapAccountsManage,
	"accounts.completeAdd":          CapAccountsManage,
	"accounts.rename":               CapAccountsManage,
	"accounts.delete":               CapAccountsManage,
	"agents.pool.get":               CapConfigRead,
	"agents.pool.set":               CapConfigAgentWrite,
	"agents.rules.get":              CapConfigRead,
	"agents.rules.set":              CapConfigAgentWrite,
	"automation.holds":              CapAutomationHold,
	"automation.hold.set":           CapAutomationHold,
	"automation.get":                CapMetricsRead,
	"automation.set":                CapAutomationManage,
	"keepalive.session.get":         CapMetricsRead,
	"keepalive.session.set":         CapAutomationManage,
	"keepalive.list":                CapMetricsRead,
	"sessions.compact":              CapAutomationManage,
	"providers.modelSuggestion":     CapModelsReadV2,
	"providers.catalogStatus":       CapModelsReadV2,
	"providers.catalogRefresh":      CapModelsReadV2,
	"providers.resolveModelPreview": CapModelsReadV2,
	"providers.discoverModels":      CapModelsReadV2,
	"providers.updateModel":         CapModelsWrite,
	"providers.updateModels":        CapModelsWrite,
	"storage.blob.put":              CapStorageBlob,
	"storage.blob.get":              CapStorageBlob,
	"storage.blob.delete":           CapStorageBlob,
	"storage.blob.list":             CapStorageBlob,
	"storage.blob.importZip":        CapStorageBlob,
	"ui.hud":                        CapUIHUD,
	"workspace.worktrees":           CapWorkspaceRead,
	"workspace.conflicts":           CapWorkspaceRead,
	"extbridge.status":              CapExtBridgeManage,
	"extbridge.save":                CapExtBridgeManage,
	"extbridge.takeover":            CapExtBridgeManage,
	"extbridge.cert.install":        CapExtBridgeManage,
	"extbridge.cert.uninstall":      CapExtBridgeManage,
	"extbridge.sysproxy.apply":      CapExtBridgeManage,
	"extbridge.sysproxy.restore":    CapExtBridgeManage,
	"extbridge.test":                CapExtBridgeManage,
}

// notifyChannelActionSuffix reports whether action is one of the vault-backed
// notifier channel actions. Authorization is handled by Grants.Authorize and
// the delivery path, which require the credentials:notifier-channels grant
// (plus net:https or a matching net:<host> for save/send).
func isNotifyChannelAction(action string) bool {
	return strings.HasPrefix(action, "notify.channel.")
}

// eventScopeCapability maps an event scope to the capability that reveals it.
// Scopes that are not listed are never delivered to a plugin, so a new internal
// scope does not silently become plugin-visible.
var eventScopeCapability = map[string]string{
	"cache":      CapMetricsRead,
	"automation": CapMetricsRead,
	"schedule":   CapScheduleManage,
	// activity carries counters only (turn and tool lifecycle), never message
	// text or tool input/output. It is deliberately separate from
	// "session:<id>": a panel that renders numbers must not be handed the
	// transcript stream it would need sessions:read to receive.
	"activity":  CapMetricsRead,
	"recovery":  CapRecoveryManage,
	"accounts":  CapAccountsRead,
	"keepalive": CapAutomationManage,
	"extbridge": CapExtBridgeManage,
}

// EventScopeAllowed reports whether a plugin may subscribe to one event scope.
// Session scopes carry a session id ("session:<id>") and need sessions:read.
func EventScopeAllowed(grants Grants, scope string) bool {
	if scope == "recovery" {
		// The recovery scope is a read-only status stream: entries, waiters and
		// rate-limited session announcements. Either capability grants read
		// access; recovery.check/watch/unwatch remain exclusively gated on
		// recovery:manage in the action table, so metrics-read never widens into
		// control over automatic continuation.
		return grants.Has(CapMetricsRead) || grants.Has(CapRecoveryManage)
	}
	if capability, ok := eventScopeCapability[scope]; ok {
		return grants.Has(capability)
	}
	if strings.HasPrefix(scope, "session:") {
		return grants.Has(CapSessionsRead)
	}
	// Planner threads publish progress under `planner:<threadId>`. A plugin that
	// may run the planner needs that stream, and nothing else can subscribe to it.
	if strings.HasPrefix(scope, "planner:") {
		return grants.Has(CapPlannerRun)
	}
	return false
}

// Authorize resolves the capability an action requires and reports it when the
// grant does not cover it. The returned error is always PLUGIN_CAPABILITY_DENIED
// so the renderer and the activity log agree on the reason.
func (g Grants) Authorize(action string) error {
	if strings.HasPrefix(action, "net.") || action == "log" || action == "report.error" || action == "runtime.info" {
		// net.fetch needs a host and is checked with the URL; the rest carry no
		// host data and are always available to an enabled plugin.
		return nil
	}
	if strings.HasPrefix(action, "credentials.") {
		// The status list and the save action are useless without a declared
		// credential name, so they are granted by the presence of one. The name
		// itself is checked per call, which is what keeps one plugin's credential
		// out of another plugin's reach.
		if len(g.credentials) == 0 {
			return capabilityDenied(action, capCredentialPre+"<name>")
		}
		return nil
	}
	if isNotifyChannelAction(action) {
		// Notifier channel actions live entirely behind the vault: no channel
		// secret is ever returned to the caller, so the credential grant plus
		// (for save/send) the network grant decided in the delivery path are
		// the whole authorization surface.
		if !g.AllowsCredential(notifierChannelCredential) {
			return capabilityDenied(action, capCredentialPre+notifierChannelCredential)
		}
		return nil
	}
	capability, ok := actionCapability[action]
	if !ok {
		return capabilityDenied(action, "UNKNOWN_ACTION")
	}
	if !g.Has(capability) {
		return capabilityDenied(action, capability)
	}
	return nil
}

// AuthorizeNetURL checks the host allowlist for a proxied request. The broad
// `net:https` declaration admits any host, but only over TLS: a user who chose a
// remote OpenAI-compatible endpoint approved an encrypted destination, not
// cleartext access to every host.
func (g Grants) AuthorizeNetURL(action string, parsed *url.URL) error {
	if parsed != nil && g.AllowsHost(parsed.Hostname()) {
		return nil
	}
	if parsed != nil && parsed.Scheme == "https" && g.Has(CapNetHTTPS) {
		host := strings.TrimSuffix(parsed.Hostname(), ".")
		if _, err := parseNetHost(host); err != nil {
			return apiError(403, "PLUGIN_NET_HOST_DENIED", "插件网络目标主机名无效 "+host)
		}
		return nil
	}
	host := ""
	if parsed != nil {
		host = parsed.Hostname()
	}
	return capabilityDenied(action, capNetPrefix+host)
}

// AuthorizeCredential checks that a plugin declared the credential it wants
// injected. The plaintext never leaves this check's caller.
func (g Grants) AuthorizeCredential(action, name string) error {
	if !g.AllowsCredential(name) {
		return capabilityDenied(action, capCredentialPre+name)
	}
	return nil
}

func capabilityDenied(action, capability string) error {
	return apiError(403, "PLUGIN_CAPABILITY_DENIED", fmt.Sprintf("插件没有 %s 能力，已拒绝 %s", capability, action))
}

// WithoutPrivileged drops every v2 capability. The stored grant is the user's
// decision. Runtime identity advertises these names only after integrity checks.
func (g Grants) WithoutPrivileged() Grants {
	out := Grants{fixed: make(map[string]bool), hosts: append([]string(nil), g.hosts...), credentials: append([]string(nil), g.credentials...)}
	for name := range g.fixed {
		if !RequiresPrivilege(name) {
			out.fixed[name] = true
		}
	}
	return out
}

func contains(list []string, value string) bool {
	for _, item := range list {
		if item == value {
			return true
		}
	}
	return false
}

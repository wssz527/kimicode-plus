package extbridge

const (
	// AppID and AppName identify KimiCode+ in the shared Kimi Plus family
	// browser-extension coexistence lease.
	AppID   = "kimicode-plus"
	AppName = "KimiCode+"

	// DefaultPort is KimiCode+'s reserved loopback proxy port so it never
	// collides with KimiWork + (28766).
	DefaultPort = 28767

	// CanonicalPACPath is KimiCode+'s app-scoped PAC endpoint path so sibling
	// apps (such as KimiWork +) can identify ownership without ambiguity.
	CanonicalPACPath = "/kcp-extbridge.pac"

	// ModelPrefix namespaces KimiCode+ models inside the official Kimi browser
	// extension dropdown so they never collide with official or KimiWork + IDs.
	ModelPrefix = "kcp/"

	// TargetHost is the sole domain this local CA and MITM relay inspect.
	TargetHost = "agent-gw.kimi.com"

	// SelfTestHeader authenticates internal loopback self-test requests.
	SelfTestHeader = "X-KCP-Self-Test"

	// Known sibling app identifiers in the Kimi Plus family.
	SiblingKimiWorkAppID         = "kimiwork-plus"
	SiblingKimiWorkAppName       = "KimiWork +"
	SiblingKimiWorkPACPath       = "/kwp-extbridge.pac"
	SiblingKimiWorkLegacyPACPath = "/extbridge.pac"

	// MaxChatBodyBytes caps /coding/v1/chat/completions payloads (supports screenshots/images).
	MaxChatBodyBytes = 20 << 20
)

// Config holds persisted user settings for the browser extension bridge.
type Config struct {
	Enabled              bool   `json:"enabled"`
	Port                 int    `json:"port"`
	TargetModelID        string `json:"targetModelId"`
	OverrideQuickActions bool   `json:"overrideQuickActions"`
	OverrideOfficial     bool   `json:"overrideOfficial"`
	InjectModels         bool   `json:"injectModels"`
	AutoSystemProxy      bool   `json:"autoSystemProxy"`
}

// DefaultConfig returns the safe initial browser extension bridge settings.
func DefaultConfig() Config {
	return Config{
		Enabled:              false,
		Port:                 DefaultPort,
		TargetModelID:        "",
		OverrideQuickActions: false,
		OverrideOfficial:     false,
		InjectModels:         true,
		AutoSystemProxy:      true,
	}
}

// NormalizeConfig clamps invalid port numbers to DefaultPort while keeping all
// explicit user toggles intact.
func NormalizeConfig(cfg Config) Config {
	if cfg.Port < 1024 || cfg.Port > 65535 {
		cfg.Port = DefaultPort
	}
	return cfg
}

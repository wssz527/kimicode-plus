package plugins

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"enhancedkimi/internal/webassets"
)

const (
	PluginManifestFormat    = webassets.PluginManifestFormat
	PluginManifestDomain    = webassets.PluginManifestDomain
	DefaultOfficialKeyID    = "official-ed25519-2026"
	DefaultPluginReleaseTag = "plugins-latest"
	PluginManifestAssetName = webassets.PluginManifestAssetName
	maxPluginManifestBytes  = webassets.MaxPluginManifestBytes
)

var (
	sha256HexPattern  = regexp.MustCompile(`^[a-f0-9]{64}$`)
	archiveZipPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.zip$`)
	coreSemverPattern = regexp.MustCompile(`^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$`)
)

type SignedPluginManifest = webassets.SignedPluginManifest

type OfficialHostUIEntry = webassets.OfficialHostUIEntry

// OfficialPluginCatalog is the signed payload listing every official plugin
// available for independent online updates.
//
// ExtendedPlugins and HostUI are optional top-level additions kept out of the
// legacy Plugins array: a v0.2.14 client decodes this struct with standard
// json.Unmarshal, silently ignores both fields, and verifies the signature over
// the exact transmitted bytes — so the same signed file serves new and old
// clients without breaking either.
type OfficialPluginCatalog struct {
	GeneratedAt     string                `json:"generatedAt"`
	Plugins         []OfficialPluginEntry `json:"plugins"`
	ExtendedPlugins []OfficialPluginEntry `json:"extendedPlugins,omitempty"`
	HostUI          *OfficialHostUIEntry  `json:"hostUi,omitempty"`
}

// OfficialPluginEntry describes one signed official plugin release package.
type OfficialPluginEntry struct {
	ID             string   `json:"id"`
	Name           string   `json:"name"`
	Version        string   `json:"version"`
	APIVersion     int      `json:"apiVersion"`
	Description    string   `json:"description,omitempty"`
	HostVersions   []string `json:"hostVersions"`
	MinCoreVersion string   `json:"minCoreVersion,omitempty"`
	Capabilities   []string `json:"capabilities"`
	Archive        string   `json:"archive"`
	ArchiveBytes   int64    `json:"archiveBytes"`
	ArchiveSHA256  string   `json:"archiveSha256"`
	ContentDigest  string   `json:"contentDigest"`
	PublishedAt    string   `json:"publishedAt,omitempty"`
	ReleaseNotes   string   `json:"releaseNotes"`
}

// IsValidPluginVersion reports whether a version string matches the strict
// major.minor.patch manifest grammar. The release CLI uses it for --host-ui-version.
func IsValidPluginVersion(version string) bool { return versionPattern.MatchString(version) }

// IsValidCoreVersion reports whether a version string matches the core semver
// grammar. The release CLI uses it for --host-ui-min-core.
func IsValidCoreVersion(version string) bool { return webassets.IsValidCoreVersion(version) }

func (c OfficialPluginCatalog) Find(id string) (OfficialPluginEntry, bool) {
	for _, entry := range c.Plugins {
		if entry.ID == id {
			return entry, true
		}
	}
	for _, entry := range c.ExtendedPlugins {
		if entry.ID == id {
			return entry, true
		}
	}
	return OfficialPluginEntry{}, false
}

// AllPlugins merges the legacy and extended plugin arrays in a stable order
// (legacy first, then extended). This is the list every consumer that wants the
// full official offering iterates.
func (c OfficialPluginCatalog) AllPlugins() []OfficialPluginEntry {
	out := make([]OfficialPluginEntry, 0, len(c.Plugins)+len(c.ExtendedPlugins))
	out = append(out, c.Plugins...)
	out = append(out, c.ExtendedPlugins...)
	return out
}

// futureCapabilityPattern is the loose shape an unknown capability name from a
// newer core may have. Catalog validation accepts it so a future release cannot
// make an older client refuse the whole signed catalog; the strict
// ParseCapabilities check runs again at install/update time, which is where an
// unrecognized capability actually blocks.
var futureCapabilityPattern = regexp.MustCompile(`^[a-z0-9:._*-]+$`)

// ParseOfficialPublicKey decodes a base64-encoded 32-byte Ed25519 public key.
func ParseOfficialPublicKey(encoded string) (ed25519.PublicKey, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil {
		return nil, fmt.Errorf("invalid ed25519 public key encoding: %w", err)
	}
	if len(raw) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("invalid ed25519 public key length: %d", len(raw))
	}
	return ed25519.PublicKey(raw), nil
}

// ParseOfficialPrivateKey decodes either a 32-byte Ed25519 seed or a 64-byte
// Ed25519 private key encoded in base64.
func ParseOfficialPrivateKey(encoded string) (ed25519.PrivateKey, error) {
	raw, err := base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
	if err != nil {
		return nil, fmt.Errorf("invalid ed25519 private key encoding: %w", err)
	}
	switch len(raw) {
	case ed25519.SeedSize:
		return ed25519.NewKeyFromSeed(raw), nil
	case ed25519.PrivateKeySize:
		return ed25519.PrivateKey(raw), nil
	default:
		return nil, fmt.Errorf("invalid ed25519 private key length: %d", len(raw))
	}
}

func manifestSigningMessage(rawManifest []byte) []byte {
	msg := make([]byte, len(PluginManifestDomain)+len(rawManifest))
	copy(msg, PluginManifestDomain)
	copy(msg[len(PluginManifestDomain):], rawManifest)
	return msg
}

// SignPluginCatalog validates and signs an OfficialPluginCatalog with Ed25519.
// The embedded manifest JSON is compacted before signing and spliced verbatim
// into the envelope so verification hashes the exact transmitted bytes.
func SignPluginCatalog(catalog OfficialPluginCatalog, keyID string, privateKey ed25519.PrivateKey) ([]byte, error) {
	keyID = strings.TrimSpace(keyID)
	if keyID == "" {
		return nil, errors.New("keyId is required")
	}
	if len(privateKey) != ed25519.PrivateKeySize {
		return nil, errors.New("invalid ed25519 private key")
	}
	if err := validateCatalog(catalog); err != nil {
		return nil, err
	}
	manifestBytes, err := json.Marshal(catalog)
	if err != nil {
		return nil, err
	}
	sig := ed25519.Sign(privateKey, manifestSigningMessage(manifestBytes))
	envelope := SignedPluginManifest{
		Format:    PluginManifestFormat,
		KeyID:     keyID,
		Signature: base64.StdEncoding.EncodeToString(sig),
		Manifest:  json.RawMessage(manifestBytes),
	}
	var buf bytes.Buffer
	buf.WriteString("{\n")
	formatJSON, _ := json.Marshal(envelope.Format)
	keyIDJSON, _ := json.Marshal(envelope.KeyID)
	sigJSON, _ := json.Marshal(envelope.Signature)
	fmt.Fprintf(&buf, "  \"format\": %s,\n", formatJSON)
	fmt.Fprintf(&buf, "  \"keyId\": %s,\n", keyIDJSON)
	fmt.Fprintf(&buf, "  \"signature\": %s,\n", sigJSON)
	buf.WriteString("  \"manifest\": ")
	buf.Write(manifestBytes)
	buf.WriteString("\n}\n")
	out := buf.Bytes()
	pub := privateKey.Public().(ed25519.PublicKey)
	if _, err := VerifySignedPluginManifest(out, map[string]ed25519.PublicKey{keyID: pub}); err != nil {
		return nil, fmt.Errorf("self-verify signed plugin manifest: %w", err)
	}
	return out, nil
}

// VerifySignedPluginManifest validates the envelope, verifies the Ed25519
// signature against the trusted key set, and checks every catalog entry.
func VerifySignedPluginManifest(raw []byte, keys map[string]ed25519.PublicKey) (OfficialPluginCatalog, error) {
	manifestBytes, err := webassets.VerifySignedPluginManifest(raw, keys)
	if err != nil {
		return OfficialPluginCatalog{}, err
	}
	var catalog OfficialPluginCatalog
	if err := json.Unmarshal(manifestBytes, &catalog); err != nil {
		return OfficialPluginCatalog{}, errors.New("插件更新清单内容无法解析")
	}
	if err := validateCatalog(catalog); err != nil {
		return OfficialPluginCatalog{}, err
	}
	return catalog, nil
}

func validateCatalog(catalog OfficialPluginCatalog) error {
	seen := make(map[string]bool, len(catalog.Plugins)+len(catalog.ExtendedPlugins))
	for _, entry := range catalog.AllPlugins() {
		if !idPattern.MatchString(entry.ID) {
			return fmt.Errorf("插件更新清单包含无效插件 ID：%s", entry.ID)
		}
		if seen[entry.ID] {
			return fmt.Errorf("插件更新清单包含重复插件 ID：%s", entry.ID)
		}
		seen[entry.ID] = true
		if !versionPattern.MatchString(entry.Version) {
			return fmt.Errorf("插件 %s 版本号格式无效：%s", entry.ID, entry.Version)
		}
		if entry.APIVersion < 1 {
			return fmt.Errorf("插件 %s apiVersion 无效", entry.ID)
		}
		if !archiveZipPattern.MatchString(entry.Archive) || strings.Contains(entry.Archive, "..") {
			return fmt.Errorf("插件 %s 压缩包文件名无效：%s", entry.ID, entry.Archive)
		}
		if entry.ArchiveBytes <= 0 || entry.ArchiveBytes > zipLimit {
			return fmt.Errorf("插件 %s 压缩包大小超出限制", entry.ID)
		}
		if !sha256HexPattern.MatchString(entry.ArchiveSHA256) {
			return fmt.Errorf("插件 %s 压缩包校验值无效", entry.ID)
		}
		if _, err := hex.DecodeString(entry.ContentDigest); err != nil || !sha256HexPattern.MatchString(entry.ContentDigest) {
			return fmt.Errorf("插件 %s 内容摘要无效", entry.ID)
		}
		if entry.MinCoreVersion != "" && !coreSemverPattern.MatchString(entry.MinCoreVersion) {
			return fmt.Errorf("插件 %s 最低核心版本格式无效：%s", entry.ID, entry.MinCoreVersion)
		}
		if _, err := ParseCapabilities(entry.Capabilities); err != nil {
			// An unrecognized capability from a newer core is tolerated here in the
			// loose shape only. Install and update re-run ParseCapabilities and
			// refuse there, so validation failure at catalog time — which would
			// break every plugin's update for every user on an older core — never
			// happens because one entry looks ahead.
			if futureCapabilityErr(entry.Capabilities) != nil {
				return fmt.Errorf("插件 %s 能力声明无效：%w", entry.ID, err)
			}
		}
		for _, pattern := range entry.HostVersions {
			if !hostPattern.MatchString(strings.TrimSpace(pattern)) {
				return fmt.Errorf("插件 %s 适用宿主版本格式无效：%s", entry.ID, pattern)
			}
		}
	}
	if err := validateHostUIEntry(catalog.HostUI); err != nil {
		return err
	}
	return nil
}

// futureCapabilityErr reports an error only when a capability list is outside
// both the strict grammar and the forward-compatible loose grammar.
func futureCapabilityErr(caps []string) error {
	for _, raw := range caps {
		name := strings.TrimSpace(raw)
		if name == "" || !futureCapabilityPattern.MatchString(name) {
			return fmt.Errorf("capability %q 格式无效", name)
		}
	}
	return nil
}

// IsValidHostUIVersion reports whether value is a strict bare SemVer string
// without leading zeros (matching the desktop client's host-ui validation).
func IsValidHostUIVersion(value string) bool { return webassets.IsValidHostUIVersion(value) }

func validateHostUIEntry(hostUI *OfficialHostUIEntry) error {
	if hostUI == nil {
		return nil
	}
	if hostUI.ArchiveBytes > zipLimit {
		return errors.New("hostUi 压缩包大小超出限制")
	}
	if err := webassets.ValidateHostUIEntry(*hostUI); err != nil {
		return err
	}
	for _, pattern := range hostUI.HostVersions {
		if !hostPattern.MatchString(strings.TrimSpace(pattern)) {
			return fmt.Errorf("hostUi 适用宿主版本格式无效：%s", pattern)
		}
	}
	return nil
}

func parseCoreSemver(value string) (webassets.CoreSemver, bool) {
	return webassets.ParseCoreSemver(value)
}

func compareCoreSemver(left, right string) (int, bool) {
	return webassets.CompareCoreSemver(left, right)
}

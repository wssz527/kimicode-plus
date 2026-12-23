package webassets

import (
	"archive/zip"
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"regexp"
	"sort"
	"strings"
)

const (
	PluginManifestFormat    = "kimicode-plus.plugins-manifest.v1"
	PluginManifestDomain    = "kimicode-plus-plugins-manifest-v1\n"
	PluginManifestAssetName = "plugins-manifest.json"

	MaxPluginManifestBytes  = 2 << 20
	MaxHostUIArchiveBytes   = 32 << 20
	MaxHostUIExtractedBytes = 32 << 20
	MaxHostUIFileBytes      = 16 << 20
)

// EmbeddedHostUIVersion is the version of the four Host UI files compiled into
// the core. It is independent of the core release version: a core release may
// ship unchanged UI assets. Update it whenever those embedded files change.
// 0.2.33 adds feature-gated plugin settings notifications and isolates new
// provider drafts from edits while retaining the form's opening limits.
const EmbeddedHostUIVersion = "0.2.33"

// HostUIFiles is shared by the packager and desktop validator. Return a new
// slice so a caller cannot change the accepted files for other clients.
func HostUIFiles() []string {
	return []string{"renderer.js", "provider_enhance.js", "host/enhancement.js", "host/enhancement.css"}
}

// MinHostUICoreVersion is the minimum core version the current external Host UI
// line requires: hot-update bundles built from 0.2.23 assets depend on the
// shared DOM/sidebar host bus, which older cores do not provide. The plugin
// release workflow enforces this floor via TestHostUIReleaseMinCoreGate.
const MinHostUICoreVersion = "0.2.23"

var (
	sha256HexPattern  = regexp.MustCompile(`^[a-f0-9]{64}$`)
	archiveZipPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.zip$`)
	coreSemverPattern = regexp.MustCompile(`^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$`)
)

type SignedPluginManifest struct {
	Format    string          `json:"format"`
	KeyID     string          `json:"keyId"`
	Signature string          `json:"signature"`
	Manifest  json.RawMessage `json:"manifest"`
}

// OfficialHostUIEntry is the signed Host UI metadata shared by the plugin
// catalog publisher, plugin verifier and desktop resolver.
type OfficialHostUIEntry struct {
	Version        string   `json:"version"`
	MinCoreVersion string   `json:"minCoreVersion,omitempty"`
	HostVersions   []string `json:"hostVersions,omitempty"`
	Archive        string   `json:"archive"`
	ArchiveBytes   int64    `json:"archiveBytes"`
	ArchiveSHA256  string   `json:"archiveSha256"`
	ContentDigest  string   `json:"contentDigest"`
	PublishedAt    string   `json:"publishedAt,omitempty"`
	ReleaseNotes   string   `json:"releaseNotes,omitempty"`
}

func ContentDigest(files map[string][]byte) string {
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	sort.Strings(names)
	digest := sha256.New()
	for _, name := range names {
		data := files[name]
		fmt.Fprintf(digest, "%s\x00%d\x00", name, len(data))
		digest.Write(data)
	}
	return hex.EncodeToString(digest.Sum(nil))
}

func SHA256(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

func IsSHA256(value string) bool { return sha256HexPattern.MatchString(value) }

func IsValidArchiveName(value string) bool {
	return archiveZipPattern.MatchString(value) && !strings.Contains(value, "..")
}

func IsValidCoreVersion(value string) bool {
	if value == "" || value != strings.TrimSpace(value) {
		return false
	}
	_, ok := ParseCoreSemver(value)
	return ok
}

func IsValidHostUIVersion(value string) bool {
	return value != "" && value == strings.TrimSpace(value) &&
		!strings.HasPrefix(value, "v") && !strings.Contains(value, "+") &&
		IsValidCoreVersion(value)
}

func CompareCoreSemver(left, right string) (int, bool) {
	a, okA := ParseCoreSemver(left)
	b, okB := ParseCoreSemver(right)
	if !okA || !okB {
		return 0, false
	}
	for i := 0; i < 3; i++ {
		if len(a.numbers[i]) != len(b.numbers[i]) {
			if len(a.numbers[i]) < len(b.numbers[i]) {
				return -1, true
			}
			return 1, true
		}
		if cmp := strings.Compare(a.numbers[i], b.numbers[i]); cmp != 0 {
			return cmp, true
		}
	}
	if len(a.pre) == 0 || len(b.pre) == 0 {
		switch {
		case len(a.pre) == 0 && len(b.pre) == 0:
			return 0, true
		case len(a.pre) == 0:
			return 1, true
		default:
			return -1, true
		}
	}
	for i := 0; i < len(a.pre) && i < len(b.pre); i++ {
		pa, pb := a.pre[i], b.pre[i]
		numA := strings.Trim(pa, "0123456789") == ""
		numB := strings.Trim(pb, "0123456789") == ""
		switch {
		case numA && numB:
			if len(pa) != len(pb) {
				if len(pa) < len(pb) {
					return -1, true
				}
				return 1, true
			}
			if cmp := strings.Compare(pa, pb); cmp != 0 {
				return cmp, true
			}
		case numA:
			return -1, true
		case numB:
			return 1, true
		default:
			if cmp := strings.Compare(pa, pb); cmp != 0 {
				return cmp, true
			}
		}
	}
	switch {
	case len(a.pre) < len(b.pre):
		return -1, true
	case len(a.pre) > len(b.pre):
		return 1, true
	default:
		return 0, true
	}
}

type Semver struct {
	numbers [3]string
	pre     []string
}

func ParseCoreSemver(value string) (Semver, bool) {
	parts := coreSemverPattern.FindStringSubmatch(strings.TrimSpace(value))
	if parts == nil {
		return Semver{}, false
	}
	v := Semver{numbers: [3]string{parts[1], parts[2], parts[3]}}
	if parts[4] != "" {
		v.pre = strings.Split(parts[4], ".")
		for _, id := range v.pre {
			if len(id) > 1 && id[0] == '0' && strings.Trim(id, "0123456789") == "" {
				return Semver{}, false
			}
		}
	}
	return v, true
}

// ManifestSigningMessage returns the exact bytes Ed25519 signs and verifies for
// a signed plugin manifest: the frozen domain separator followed by the raw
// manifest bytes. Signers and verifiers must both use this helper so the
// message construction can never drift apart.
func ManifestSigningMessage(rawManifest []byte) []byte {
	msg := make([]byte, len(PluginManifestDomain)+len(rawManifest))
	copy(msg, PluginManifestDomain)
	copy(msg[len(PluginManifestDomain):], rawManifest)
	return msg
}

func VerifySignedPluginManifest(raw []byte, keys map[string]ed25519.PublicKey) ([]byte, error) {
	if len(raw) == 0 || len(raw) > MaxPluginManifestBytes {
		return nil, errors.New("插件更新清单为空或超过大小限制")
	}
	if len(keys) == 0 {
		return nil, errors.New("未配置官方插件签名公钥，无法验证插件更新")
	}
	var env SignedPluginManifest
	dec := json.NewDecoder(bytes.NewReader(raw))
	if err := dec.Decode(&env); err != nil {
		return nil, errors.New("插件更新清单格式无效")
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return nil, errors.New("插件更新清单包含多余内容")
	}
	if env.Format != PluginManifestFormat {
		return nil, errors.New("不支持的插件更新清单格式")
	}
	pub, ok := keys[strings.TrimSpace(env.KeyID)]
	if !ok || len(pub) != ed25519.PublicKeySize {
		return nil, errors.New("插件更新清单签名密钥不受信任")
	}
	sig, err := base64.StdEncoding.DecodeString(strings.TrimSpace(env.Signature))
	if err != nil || len(sig) != ed25519.SignatureSize {
		return nil, errors.New("插件更新清单签名格式无效")
	}
	if len(env.Manifest) == 0 {
		return nil, errors.New("插件更新清单缺少内容")
	}
	if !ed25519.Verify(pub, ManifestSigningMessage(env.Manifest), sig) {
		return nil, errors.New("插件更新清单签名校验失败，已拒绝")
	}
	return env.Manifest, nil
}

func VerifyHostUIEntry(raw []byte, keys map[string]ed25519.PublicKey) (OfficialHostUIEntry, error) {
	manifest, err := VerifySignedPluginManifest(raw, keys)
	if err != nil {
		return OfficialHostUIEntry{}, err
	}
	var payload struct {
		HostUI *OfficialHostUIEntry `json:"hostUi"`
	}
	if err := json.Unmarshal(manifest, &payload); err != nil {
		return OfficialHostUIEntry{}, errors.New("插件更新清单内容无法解析")
	}
	if payload.HostUI == nil {
		return OfficialHostUIEntry{}, errors.New("插件更新清单中不包含 hostUi 资源包")
	}
	entry := *payload.HostUI
	if err := ValidateHostUIEntry(entry); err != nil {
		return OfficialHostUIEntry{}, err
	}
	return entry, nil
}

func ValidateHostUIEntry(entry OfficialHostUIEntry) error {
	if !IsValidHostUIVersion(entry.Version) {
		return errors.New("hostUi 版本号格式无效")
	}
	if strings.TrimSpace(entry.MinCoreVersion) == "" {
		return errors.New("hostUi 缺少最低核心版本（minCoreVersion）")
	}
	if !IsValidCoreVersion(entry.MinCoreVersion) {
		return errors.New("hostUi 最低核心版本格式无效")
	}
	if !IsValidArchiveName(entry.Archive) {
		return errors.New("hostUi 压缩包文件名无效")
	}
	if entry.ArchiveBytes <= 0 || entry.ArchiveBytes > MaxHostUIArchiveBytes {
		return errors.New("hostUi 压缩包大小超出限制")
	}
	if !IsSHA256(entry.ArchiveSHA256) {
		return errors.New("hostUi 压缩包校验值无效")
	}
	if !IsSHA256(entry.ContentDigest) {
		return errors.New("hostUi 内容摘要无效")
	}
	return nil
}

func ExtractHostUIArchive(archive []byte, required []string, expectedDigest string) (map[string][]byte, error) {
	if len(archive) > MaxHostUIArchiveBytes {
		return nil, errors.New("host-ui 压缩包超出大小限制")
	}
	zr, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil {
		return nil, errors.New("host-ui 压缩包格式无效")
	}
	allowed := make(map[string]bool, len(required))
	for _, name := range required {
		allowed[name] = true
	}
	files := make(map[string][]byte, len(required))
	var total int64
	for _, zf := range zr.File {
		if zf.FileInfo().IsDir() {
			continue
		}
		if zf.Mode()&os.ModeSymlink != 0 {
			return nil, errors.New("host-ui 压缩包不允许包含符号链接")
		}
		rawName := strings.ReplaceAll(zf.Name, "\\", "/")
		if strings.HasPrefix(rawName, "/") || strings.Contains(rawName, "\x00") {
			return nil, fmt.Errorf("host-ui 压缩包包含非法路径：%s", zf.Name)
		}
		for _, seg := range strings.Split(rawName, "/") {
			if seg == ".." {
				return nil, fmt.Errorf("host-ui 压缩包包含越界路径：%s", zf.Name)
			}
		}
		clean := path.Clean(rawName)
		if strings.HasPrefix(clean, "/") || strings.HasPrefix(clean, "..") || !allowed[clean] {
			return nil, fmt.Errorf("host-ui 压缩包包含未授权文件：%s", zf.Name)
		}
		if _, dup := files[clean]; dup {
			return nil, fmt.Errorf("host-ui 压缩包包含重复文件：%s", clean)
		}
		rc, err := zf.Open()
		if err != nil {
			return nil, err
		}
		data, readErr := io.ReadAll(io.LimitReader(rc, MaxHostUIFileBytes+1))
		rc.Close()
		if readErr != nil || len(data) == 0 || int64(len(data)) > MaxHostUIFileBytes {
			return nil, fmt.Errorf("host-ui 文件内容无效或超限：%s", clean)
		}
		total += int64(len(data))
		if total > MaxHostUIExtractedBytes {
			return nil, errors.New("host-ui 解压总大小超出限制")
		}
		files[clean] = data
	}
	for _, req := range required {
		if _, ok := files[req]; !ok {
			return nil, fmt.Errorf("host-ui 压缩包缺少必需文件：%s", req)
		}
	}
	if ContentDigest(files) != expectedDigest {
		return nil, errors.New("host-ui 内容摘要与签名清单不匹配")
	}
	return files, nil
}

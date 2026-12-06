package desktop

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"enhancedkimi/internal/webassets"
	officialplugins "enhancedkimi/plugins"
)

const (
	hostUIManifestFormat     = "kimicode-plus.plugins-manifest.v1"
	hostUIManifestDomain     = "kimicode-plus-plugins-manifest-v1\n"
	hostUIManifestAssetName  = "plugins-manifest.json"
	hostUIFailedMarkerName   = "failed-bundle.json"
	hostUIDefaultReleaseTag  = "plugins-latest"
	hostUIDefaultRepo        = "wssz527/kimicode-plus"
	hostUIDefaultCNBBase     = "https://cnb.cool"
	hostUIDefaultGitHubBase  = "https://github.com"
	hostUIMaxManifestBytes   = 2 << 20
	hostUIMaxArchiveBytes    = 32 << 20
	hostUIMaxExtractedBytes  = 32 << 20
	hostUIMaxSingleFileBytes = 16 << 20
	hostUICheckTimeout       = 8 * time.Second
	hostUIDownloadTimeout    = 60 * time.Second
)

var (
	hostUIRequiredFiles = []string{
		"renderer.js",
		"provider_enhance.js",
		"host/enhancement.js",
		"host/enhancement.css",
	}
	hostUISHA256Pattern  = regexp.MustCompile(`^[a-f0-9]{64}$`)
	hostUIArchivePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.zip$`)
	hostUIRepoPattern    = regexp.MustCompile(`^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`)
	hostUISemverPattern  = regexp.MustCompile(`^v?(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$`)
	hostUIDigitsPattern  = regexp.MustCompile(`^[0-9]+$`)
)

// HostUIEntry mirrors plugins.OfficialHostUIEntry inside the signed
// plugins-manifest.json catalog. Kept in package desktop so desktop never has
// to import internal/plugins (avoiding test import cycles).
type HostUIEntry struct {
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

// HostUIAssets holds the resolved host UI script and stylesheet bundle used by
// all three injection paths (macOS inspector, Windows main bridge, Windows CDP).
type HostUIAssets struct {
	Source         string
	Version        string
	RendererJS     string
	ProviderJS     string
	ModuleJS       string
	CSS            string
	RendererBundle string
	BundleHash     string
	ContentDigest  string
	ManifestSHA256 string
	FallbackReason string
}

// HostUIStatus is the snapshot exposed to settings and bridge callers.
type HostUIStatus struct {
	Source          string `json:"source"`
	ActiveVersion   string `json:"activeVersion,omitempty"`
	ActiveDigest    string `json:"activeDigest"`
	FallbackReason  string `json:"fallbackReason,omitempty"`
	LatestVersion   string `json:"latestVersion,omitempty"`
	MinCoreVersion  string `json:"minCoreVersion,omitempty"`
	CoreCompatible  bool   `json:"coreCompatible"`
	UpdateAvailable bool   `json:"updateAvailable"`
	ArchiveBytes    int64  `json:"archiveBytes,omitempty"`
	PublishedAt     string `json:"publishedAt,omitempty"`
	ReleaseNotes    string `json:"releaseNotes,omitempty"`
	CheckedAt       string `json:"checkedAt,omitempty"`
	CheckSource     string `json:"checkSource,omitempty"`
	Error           string `json:"error,omitempty"`
	ReattachError   string `json:"reattachError,omitempty"`
}

// HostUIOptions configures signed host-ui hot-update resolution and fetching.
type HostUIOptions struct {
	DataDir              string
	CoreVersion          string
	Repo                 string
	ReleaseTag           string
	ReleaseBaseURL       string
	MirrorReleaseBaseURL string
	AllowInsecureHTTP    bool
	HTTPClient           *http.Client
	OfficialKeys         map[string]ed25519.PublicKey
	OnApplyReattach      func(ctx context.Context) error
	OnApplied            func(ctx context.Context)
}

var (
	defaultHostUIKeysMu sync.RWMutex
	defaultHostUIKeys   map[string]ed25519.PublicKey
)

// SetDefaultHostUIKeys registers the trusted Ed25519 public keys used when
// resolving signed host-ui bundles outside a specific HostUIManager instance.
func SetDefaultHostUIKeys(keys map[string]ed25519.PublicKey) {
	defaultHostUIKeysMu.Lock()
	defer defaultHostUIKeysMu.Unlock()
	if len(keys) == 0 {
		defaultHostUIKeys = nil
		return
	}
	copied := make(map[string]ed25519.PublicKey, len(keys))
	for id, key := range keys {
		copied[id] = append(ed25519.PublicKey(nil), key...)
	}
	defaultHostUIKeys = copied
}

// DefaultHostUIKeys returns a snapshot of the registered Ed25519 public keys,
// falling back to the compiled official signing keys when no override was set.
func DefaultHostUIKeys() map[string]ed25519.PublicKey {
	defaultHostUIKeysMu.RLock()
	defer defaultHostUIKeysMu.RUnlock()
	if len(defaultHostUIKeys) == 0 {
		return officialplugins.OfficialPublicKeys()
	}
	copied := make(map[string]ed25519.PublicKey, len(defaultHostUIKeys))
	for id, key := range defaultHostUIKeys {
		copied[id] = append(ed25519.PublicKey(nil), key...)
	}
	return copied
}

func buildRendererBundle(providerJS, rendererJS string) string {
	return "function(options) {\n" + providerJS + "\n" + rendererJS + "\nreturn installNativeRenderer(options);\n}"
}

func computeInjectBundleHash(bootstrap, bundle, moduleJS, css string) string {
	h := sha256.New()
	h.Write([]byte(bootstrap))
	h.Write([]byte{0})
	h.Write([]byte(bundle))
	h.Write([]byte{0})
	h.Write([]byte(moduleJS))
	h.Write([]byte{0})
	h.Write([]byte(css))
	h.Write([]byte{0})
	return fmt.Sprintf("%x", h.Sum(nil))
}

func hostUIManifestSHA256(raw []byte) string {
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func sameHostUIBundle(resolved HostUIAssets, version, contentDigest, manifestSHA256 string) bool {
	if resolved.Source != "hot-update" {
		return false
	}
	if resolved.Version != version || resolved.ContentDigest != contentDigest {
		return false
	}
	if manifestSHA256 != "" && resolved.ManifestSHA256 != manifestSHA256 {
		return false
	}
	return true
}

// HostUIContentDigest computes the deterministic directory digest matching
// plugins.ContentDigest so cmd/plugin-release and desktop verify the exact same hash.
func HostUIContentDigest(files map[string][]byte) string {
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	sort.Strings(names)
	h := sha256.New()
	for _, name := range names {
		data := files[name]
		fmt.Fprintf(h, "%s\x00%d\x00", name, len(data))
		h.Write(data)
	}
	return hex.EncodeToString(h.Sum(nil))
}

func resolveEmbeddedHostUIAssets(fallbackReason string) (HostUIAssets, error) {
	assets := webassets.FS()
	moduleBytes, err := fs.ReadFile(assets, "host/enhancement.js")
	if err != nil {
		return HostUIAssets{}, err
	}
	cssBytes, err := fs.ReadFile(assets, "host/enhancement.css")
	if err != nil {
		return HostUIAssets{}, err
	}
	files := map[string][]byte{
		"renderer.js":          []byte(rendererSource),
		"provider_enhance.js":  []byte(providerEnhanceSource),
		"host/enhancement.js":  moduleBytes,
		"host/enhancement.css": cssBytes,
	}
	bundle := buildRendererBundle(providerEnhanceSource, rendererSource)
	return HostUIAssets{
		Source:         "embedded",
		Version:        "embedded",
		RendererJS:     rendererSource,
		ProviderJS:     providerEnhanceSource,
		ModuleJS:       string(moduleBytes),
		CSS:            string(cssBytes),
		RendererBundle: bundle,
		BundleHash:     computeInjectBundleHash(bootstrapSource, bundle, string(moduleBytes), string(cssBytes)),
		ContentDigest:  HostUIContentDigest(files),
		FallbackReason: fallbackReason,
	}, nil
}

type pinnedHostUIDataDir struct {
	realDir string
	info    os.FileInfo
}

type hostUIFailedBundleRecord struct {
	Digest        string `json:"digest,omitempty"`
	Reason        string `json:"reason"`
	QuarantinedAt string `json:"quarantinedAt,omitempty"`
}

var (
	pinnedHostUIDataDirsMu sync.Mutex
	pinnedHostUIDataDirs   = map[string]pinnedHostUIDataDir{}
	// hostUIDirLocks serializes QuarantineFailedHostUIBundle, Apply's disk commit
	// and Reset on the same <realDir>/host-ui, so a quarantine running after an
	// Apply's reattach can never RemoveAll a bundle a concurrent Apply installed.
	hostUIDirLocksMu sync.Mutex
	hostUIDirLocks   = map[string]*sync.Mutex{}
)

func hostUIDirMutex(realDir string) *sync.Mutex {
	hostUIDirLocksMu.Lock()
	defer hostUIDirLocksMu.Unlock()
	mu, ok := hostUIDirLocks[realDir]
	if !ok {
		mu = &sync.Mutex{}
		hostUIDirLocks[realDir] = mu
	}
	return mu
}

// openVerifiedSubRoot opens name under parent as a real non-symlink directory
// and confirms the opened handle still refers to the same file as the Lstat, so
// a same-path replacement between the check and the open cannot slip through.
func openVerifiedSubRoot(parent *os.Root, name string) (*os.Root, error) {
	st, err := parent.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return nil, fmt.Errorf("拒绝沿符号链接或非目录打开：%s", name)
	}
	child, err := parent.OpenRoot(name)
	if err != nil {
		return nil, err
	}
	openedSt, err := child.Stat(".")
	if err != nil {
		child.Close()
		return nil, err
	}
	if !openedSt.IsDir() || !os.SameFile(st, openedSt) {
		child.Close()
		return nil, fmt.Errorf("目录 %s 在打开前被替换", name)
	}
	return child, nil
}

// openPinnedHostUIDataRoot verifies dataDir is a real non-symlink directory,
// opens an *os.Root on its resolved path, and verifies the opened directory's
// underlying file identity (via root.Stat(".")) against the process-wide pin.
// Checking the already-opened handle eliminates the TOCTOU window between path
// verification and os.OpenRoot.
func openPinnedHostUIDataRoot(dataDir string) (*os.Root, string, os.FileInfo, error) {
	cleaned := filepath.Clean(strings.TrimSpace(dataDir))
	if cleaned == "" || cleaned == "." {
		return nil, "", nil, errors.New("缺少数据目录")
	}
	st, err := os.Lstat(cleaned)
	if err != nil {
		return nil, "", nil, err
	}
	if !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
		return nil, "", nil, errors.New("数据目录路径无效")
	}
	real, err := filepath.EvalSymlinks(cleaned)
	if err != nil || real == "" {
		return nil, "", nil, errors.New("无法校验数据目录真实路径")
	}
	root, err := os.OpenRoot(real)
	if err != nil {
		return nil, "", nil, err
	}
	openedInfo, err := root.Stat(".")
	if err != nil || !openedInfo.IsDir() {
		root.Close()
		return nil, "", nil, errors.New("数据目录真实路径无效")
	}
	// The identity check closes the first-pin window too: a swap that replaced
	// the path between Lstat and OpenRoot leaves two different files behind.
	if !os.SameFile(st, openedInfo) {
		root.Close()
		return nil, "", nil, errors.New("数据目录在打开前被替换")
	}
	// Re-check canonical path after opening to detect an ancestor swap that raced
	// between EvalSymlinks and OpenRoot even on the very first pin call.
	realAfter, afterErr := filepath.EvalSymlinks(cleaned)
	if afterErr != nil || realAfter != real {
		root.Close()
		return nil, "", nil, errors.New("数据目录或祖先路径被重定向")
	}
	pinnedHostUIDataDirsMu.Lock()
	defer pinnedHostUIDataDirsMu.Unlock()
	if pinned, ok := pinnedHostUIDataDirs[cleaned]; ok {
		if real != pinned.realDir || (pinned.info != nil && !os.SameFile(pinned.info, openedInfo)) {
			root.Close()
			return nil, "", nil, errors.New("数据目录或祖先路径被重定向")
		}
		return root, real, openedInfo, nil
	}
	pinnedHostUIDataDirs[cleaned] = pinnedHostUIDataDir{realDir: real, info: openedInfo}
	return root, real, openedInfo, nil
}

func readHostUIFailedReason(hostRoot *os.Root) string {
	if hostRoot == nil {
		return ""
	}
	st, err := hostRoot.Lstat(hostUIFailedMarkerName)
	if err != nil || !st.Mode().IsRegular() || st.Size() <= 0 || st.Size() > 16<<10 {
		return ""
	}
	raw, err := hostRoot.ReadFile(hostUIFailedMarkerName)
	if err != nil {
		return ""
	}
	var rec hostUIFailedBundleRecord
	if json.Unmarshal(raw, &rec) != nil {
		return ""
	}
	return strings.TrimSpace(rec.Reason)
}

// QuarantineFailedHostUIBundle isolates an external host-ui bundle that failed
// during live host injection (e.g., an offline-applied bundle whose script threw
// on startup), records the failure reason for Status/FallbackReason, and removes
// `active` when it matches failedDigest so future resolves fall back to embedded.
// The per-directory mutex keeps the digest check, the RemoveAll and the marker
// write serial against Apply's commit, so a quarantine triggered after a
// reattach failure can never delete a bundle a concurrent Apply activated.
func QuarantineFailedHostUIBundle(dataDir, failedDigest, reason string) error {
	if strings.TrimSpace(dataDir) == "" {
		return nil
	}
	dataRoot, realDir, _, err := openPinnedHostUIDataRoot(dataDir)
	if err != nil {
		return err
	}
	defer dataRoot.Close()
	lock := hostUIDirMutex(realDir)
	lock.Lock()
	defer lock.Unlock()
	hostRoot, err := openVerifiedSubRoot(dataRoot, "host-ui")
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	defer hostRoot.Close()
	if err := ensureNoSymlinkInRoot(hostRoot, "active"); err != nil {
		return err
	}
	if err := ensureNoSymlinkInRoot(hostRoot, hostUIFailedMarkerName); err != nil {
		return err
	}
	shouldRemoveActive := failedDigest == ""
	activeMatched := shouldRemoveActive
	if !shouldRemoveActive {
		if activeRoot, openErr := openVerifiedSubRoot(hostRoot, "active"); openErr == nil {
			if files, readErr := readVerifiedHostUIRoot(activeRoot); readErr != nil || HostUIContentDigest(files) == failedDigest {
				shouldRemoveActive = true
				activeMatched = true
			}
			activeRoot.Close()
		} else if os.IsNotExist(openErr) {
			activeMatched = true
		}
	}
	if !activeMatched {
		return nil
	}
	if shouldRemoveActive {
		_ = hostRoot.RemoveAll("active")
	}
	msg := strings.TrimSpace(reason)
	if msg == "" {
		msg = "外部 host-ui 资源包注入宿主失败，已隔离并回退内嵌版本"
	}
	raw, err := json.Marshal(hostUIFailedBundleRecord{
		Digest:        failedDigest,
		Reason:        msg,
		QuarantinedAt: time.Now().UTC().Format(time.RFC3339),
	})
	if err != nil {
		return err
	}
	return hostRoot.WriteFile(hostUIFailedMarkerName, raw, 0o600)
}

// ResolveHostUIAssets loads the verified active external host-ui hot-update
// bundle when present, validly Ed25519-signed, intact on disk and compatible
// with coreVersion; otherwise it falls back cleanly to the embedded assets.
func ResolveHostUIAssets(dataDir, coreVersion string, keys map[string]ed25519.PublicKey) (HostUIAssets, error) {
	if strings.TrimSpace(dataDir) == "" {
		return resolveEmbeddedHostUIAssets("")
	}
	dataRoot, _, _, err := openPinnedHostUIDataRoot(dataDir)
	if err != nil {
		if os.IsNotExist(err) {
			return resolveEmbeddedHostUIAssets("")
		}
		return resolveEmbeddedHostUIAssets(err.Error() + "，已回退内嵌版本")
	}
	defer dataRoot.Close()
	return resolveHostUIAssetsFromRoot(dataRoot, coreVersion, keys)
}

func resolveHostUIAssetsFromRoot(dataRoot *os.Root, coreVersion string, keys map[string]ed25519.PublicKey) (HostUIAssets, error) {
	hostRoot, err := openVerifiedSubRoot(dataRoot, "host-ui")
	if err != nil {
		if os.IsNotExist(err) {
			return resolveEmbeddedHostUIAssets("")
		}
		if errors.Is(err, os.ErrNotExist) || strings.Contains(err.Error(), "符号链接") || strings.Contains(err.Error(), "被替换") {
			return resolveEmbeddedHostUIAssets("外部 host-ui 根目录无效，已回退内嵌版本")
		}
		return resolveEmbeddedHostUIAssets("无法打开外部 host-ui 根目录，已回退内嵌版本")
	}
	defer hostRoot.Close()
	return resolveHostUIBundle(hostRoot, "active", coreVersion, keys)
}

func resolveHostUIBundle(hostRoot *os.Root, name, coreVersion string, keys map[string]ed25519.PublicKey) (HostUIAssets, error) {
	activeRoot, err := openVerifiedSubRoot(hostRoot, name)
	if err != nil {
		if os.IsNotExist(err) {
			return resolveEmbeddedHostUIAssets(readHostUIFailedReason(hostRoot))
		}
		return resolveEmbeddedHostUIAssets("外部 host-ui 目录无效，已回退内嵌版本")
	}
	defer activeRoot.Close()
	if st, err := activeRoot.Lstat(hostUIManifestAssetName); err != nil {
		if os.IsNotExist(err) {
			return resolveEmbeddedHostUIAssets("")
		}
		return resolveEmbeddedHostUIAssets("无法读取外部 host-ui 签名清单，已回退内嵌版本")
	} else if !st.Mode().IsRegular() {
		return resolveEmbeddedHostUIAssets("外部 host-ui 签名清单文件无效，已回退内嵌版本")
	}
	rawManifest, err := activeRoot.ReadFile(hostUIManifestAssetName)
	if err != nil {
		if os.IsNotExist(err) {
			return resolveEmbeddedHostUIAssets("")
		}
		return resolveEmbeddedHostUIAssets("无法读取外部 host-ui 签名清单，已回退内嵌版本")
	}
	if len(keys) == 0 {
		keys = DefaultHostUIKeys()
	}
	entry, err := verifySignedHostUIManifest(rawManifest, keys)
	if err != nil {
		return resolveEmbeddedHostUIAssets("外部 host-ui 签名校验失败，已回退内嵌版本：" + err.Error())
	}
	if !hostUICoreCompatible(coreVersion, entry.MinCoreVersion) {
		return resolveEmbeddedHostUIAssets(fmt.Sprintf("外部 host-ui 需要核心版本 >= %s，已回退内嵌版本", entry.MinCoreVersion))
	}
	files, err := readVerifiedHostUIRoot(activeRoot)
	if err != nil {
		return resolveEmbeddedHostUIAssets("外部 host-ui 资源文件不完整，已回退内嵌版本：" + err.Error())
	}
	digest := HostUIContentDigest(files)
	if digest != entry.ContentDigest {
		return resolveEmbeddedHostUIAssets("外部 host-ui 内容摘要与签名清单不匹配，已回退内嵌版本")
	}
	rendererJS := string(files["renderer.js"])
	providerJS := string(files["provider_enhance.js"])
	moduleJS := string(files["host/enhancement.js"])
	css := string(files["host/enhancement.css"])
	bundle := buildRendererBundle(providerJS, rendererJS)
	return HostUIAssets{
		Source:         "hot-update",
		Version:        entry.Version,
		RendererJS:     rendererJS,
		ProviderJS:     providerJS,
		ModuleJS:       moduleJS,
		CSS:            css,
		RendererBundle: bundle,
		BundleHash:     computeInjectBundleHash(bootstrapSource, bundle, moduleJS, css),
		ContentDigest:  digest,
		ManifestSHA256: hostUIManifestSHA256(rawManifest),
	}, nil
}

func injectBundleHashFor(dataDir, coreVersion string) string {
	assets, err := ResolveHostUIAssets(dataDir, coreVersion, DefaultHostUIKeys())
	if err == nil {
		return assets.BundleHash
	}
	return computeInjectBundleHash(bootstrapSource, buildRendererBundle(providerEnhanceSource, rendererSource), "", "")
}

func readVerifiedHostUIRoot(activeRoot *os.Root) (map[string][]byte, error) {
	filesRoot, err := openVerifiedSubRoot(activeRoot, "files")
	if err != nil {
		return nil, errors.New("host-ui 资源目录无效")
	}
	defer filesRoot.Close()
	files := make(map[string][]byte, len(hostUIRequiredFiles))
	var total int64
	for _, rel := range hostUIRequiredFiles {
		parts := strings.Split(rel, "/")
		cur := ""
		for _, part := range parts[:len(parts)-1] {
			if cur == "" {
				cur = part
			} else {
				cur = cur + "/" + part
			}
			st, stErr := filesRoot.Lstat(cur)
			if stErr != nil || !st.IsDir() || st.Mode()&os.ModeSymlink != 0 {
				return nil, fmt.Errorf("无效目录：%s", rel)
			}
		}
		st, stErr := filesRoot.Lstat(rel)
		if stErr != nil || !st.Mode().IsRegular() {
			return nil, fmt.Errorf("缺少必需文件：%s", rel)
		}
		if st.Size() <= 0 || st.Size() > hostUIMaxSingleFileBytes {
			return nil, fmt.Errorf("文件大小超出限制：%s", rel)
		}
		total += st.Size()
		if total > hostUIMaxExtractedBytes {
			return nil, errors.New("host-ui 资源总大小超出限制")
		}
		data, readErr := filesRoot.ReadFile(rel)
		if readErr != nil {
			return nil, readErr
		}
		files[rel] = data
	}
	return files, nil
}

func verifySignedHostUIManifest(raw []byte, keys map[string]ed25519.PublicKey) (HostUIEntry, error) {
	if len(raw) == 0 || len(raw) > hostUIMaxManifestBytes {
		return HostUIEntry{}, errors.New("签名清单为空或超过大小限制")
	}
	if len(keys) == 0 {
		return HostUIEntry{}, errors.New("未配置官方签名公钥")
	}
	var env struct {
		Format    string          `json:"format"`
		KeyID     string          `json:"keyId"`
		Signature string          `json:"signature"`
		Manifest  json.RawMessage `json:"manifest"`
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	if err := dec.Decode(&env); err != nil {
		return HostUIEntry{}, errors.New("签名清单格式无效")
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return HostUIEntry{}, errors.New("签名清单包含多余内容")
	}
	if env.Format != hostUIManifestFormat {
		return HostUIEntry{}, errors.New("不支持的签名清单格式")
	}
	pub, ok := keys[strings.TrimSpace(env.KeyID)]
	if !ok || len(pub) != ed25519.PublicKeySize {
		return HostUIEntry{}, errors.New("签名密钥不受信任")
	}
	sig, err := base64.StdEncoding.DecodeString(strings.TrimSpace(env.Signature))
	if err != nil || len(sig) != ed25519.SignatureSize {
		return HostUIEntry{}, errors.New("签名格式无效")
	}
	if len(env.Manifest) == 0 {
		return HostUIEntry{}, errors.New("签名清单缺少内容")
	}
	msg := make([]byte, len(hostUIManifestDomain)+len(env.Manifest))
	copy(msg, hostUIManifestDomain)
	copy(msg[len(hostUIManifestDomain):], env.Manifest)
	if !ed25519.Verify(pub, msg, sig) {
		return HostUIEntry{}, errors.New("Ed25519 签名校验失败")
	}
	var payload struct {
		HostUI *HostUIEntry `json:"hostUi"`
	}
	if err := json.Unmarshal(env.Manifest, &payload); err != nil {
		return HostUIEntry{}, errors.New("清单内容无法解析")
	}
	if payload.HostUI == nil {
		return HostUIEntry{}, errors.New("清单中不包含 hostUi 资源包")
	}
	entry := *payload.HostUI
	if err := validateHostUIEntry(entry); err != nil {
		return HostUIEntry{}, err
	}
	return entry, nil
}

func isStrictHostUISemver(value string, allowVPrefix bool) bool {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" || trimmed != value {
		return false
	}
	if !allowVPrefix && (strings.HasPrefix(trimmed, "v") || strings.Contains(trimmed, "+")) {
		return false
	}
	parts := hostUISemverPattern.FindStringSubmatch(trimmed)
	if parts == nil {
		return false
	}
	if parts[4] != "" {
		for _, id := range strings.Split(parts[4], ".") {
			if len(id) > 1 && id[0] == '0' && hostUIDigitsPattern.MatchString(id) {
				return false
			}
		}
	}
	return true
}

func validateHostUIEntry(entry HostUIEntry) error {
	if !isStrictHostUISemver(entry.Version, false) {
		return fmt.Errorf("hostUi 版本号无效：%s", entry.Version)
	}
	if strings.TrimSpace(entry.MinCoreVersion) == "" || !isStrictHostUISemver(entry.MinCoreVersion, true) {
		return fmt.Errorf("hostUi 最低核心版本无效：%s", entry.MinCoreVersion)
	}
	if !hostUIArchivePattern.MatchString(entry.Archive) || strings.Contains(entry.Archive, "..") {
		return fmt.Errorf("hostUi 压缩包文件名无效：%s", entry.Archive)
	}
	if entry.ArchiveBytes <= 0 || entry.ArchiveBytes > hostUIMaxArchiveBytes {
		return errors.New("hostUi 压缩包大小超出限制")
	}
	if !hostUISHA256Pattern.MatchString(entry.ArchiveSHA256) {
		return errors.New("hostUi 压缩包 SHA-256 无效")
	}
	if !hostUISHA256Pattern.MatchString(entry.ContentDigest) {
		return errors.New("hostUi 内容摘要无效")
	}
	return nil
}

func hostUICoreCompatible(coreVersion, minCoreVersion string) bool {
	min := strings.TrimSpace(minCoreVersion)
	if min == "" {
		return false
	}
	cur := strings.TrimSpace(coreVersion)
	if cur == "" {
		return false
	}
	cmp, ok := compareHostUISemver(cur, min)
	if !ok {
		return false
	}
	return cmp >= 0
}

func compareHostUISemver(left, right string) (int, bool) {
	a := hostUISemverPattern.FindStringSubmatch(strings.TrimSpace(left))
	b := hostUISemverPattern.FindStringSubmatch(strings.TrimSpace(right))
	if a == nil || b == nil {
		return 0, false
	}
	for i := 1; i <= 3; i++ {
		if cmp := compareNumericSegment(a[i], b[i]); cmp != 0 {
			return cmp, true
		}
	}
	preA, preB := a[4], b[4]
	if preA == "" && preB == "" {
		return 0, true
	}
	if preA == "" {
		return 1, true
	}
	if preB == "" {
		return -1, true
	}
	partsA := strings.Split(preA, ".")
	partsB := strings.Split(preB, ".")
	limit := len(partsA)
	if len(partsB) < limit {
		limit = len(partsB)
	}
	for i := 0; i < limit; i++ {
		pa, pb := partsA[i], partsB[i]
		if pa == pb {
			continue
		}
		numA := hostUIDigitsPattern.MatchString(pa)
		numB := hostUIDigitsPattern.MatchString(pb)
		switch {
		case numA && numB:
			if cmp := compareNumericSegment(pa, pb); cmp != 0 {
				return cmp, true
			}
		case numA != numB:
			if numA {
				return -1, true
			}
			return 1, true
		default:
			return strings.Compare(pa, pb), true
		}
	}
	if len(partsA) < len(partsB) {
		return -1, true
	}
	if len(partsA) > len(partsB) {
		return 1, true
	}
	return 0, true
}

func compareNumericSegment(a, b string) int {
	a = strings.TrimLeft(a, "0")
	b = strings.TrimLeft(b, "0")
	if len(a) != len(b) {
		if len(a) < len(b) {
			return -1
		}
		return 1
	}
	return strings.Compare(a, b)
}

type hostUIRollbackReattachKey struct{}

func withHostUIRollbackReattach(ctx context.Context) context.Context {
	return context.WithValue(ctx, hostUIRollbackReattachKey{}, true)
}

func isHostUIRollbackReattach(ctx context.Context) bool {
	if ctx == nil {
		return false
	}
	v, _ := ctx.Value(hostUIRollbackReattachKey{}).(bool)
	return v
}

type hostUIApplyReattachKey struct{}

func withHostUIApplyReattach(ctx context.Context) context.Context {
	return context.WithValue(ctx, hostUIApplyReattachKey{}, true)
}

func isHostUIApplyReattach(ctx context.Context) bool {
	if ctx == nil {
		return false
	}
	v, _ := ctx.Value(hostUIApplyReattachKey{}).(bool)
	return v
}

// These two are vars so tests can shorten them and prove the child eval timeout
// fires before the parent attach context's deadline.
var (
	hostUIHotUpdateEvalTimeout = 20 * time.Second
	hostUIFallbackRetryTimeout = 15 * time.Second
)

func hostUIEvalContext(parent context.Context, isHotUpdate bool) (context.Context, context.CancelFunc) {
	if !isHotUpdate || isHostUIApplyReattach(parent) {
		return parent, func() {}
	}
	return context.WithTimeout(parent, hostUIHotUpdateEvalTimeout)
}

func hostUIFallbackContext(parent context.Context) (context.Context, context.CancelFunc) {
	base, cancel := context.WithTimeout(context.WithoutCancel(parent), hostUIFallbackRetryTimeout)
	stop := context.AfterFunc(parent, func() {
		if errors.Is(parent.Err(), context.Canceled) {
			cancel()
		}
	})
	return base, func() {
		stop()
		cancel()
	}
}

// HostUIManager handles checking, downloading, verifying, activating, rolling
// back and resetting signed external host-ui bundles from the plugins-latest channel.
type HostUIManager struct {
	dataDir           string
	pinnedRealDir     string
	pinnedInfo        os.FileInfo
	coreVersion       string
	releaseTag        string
	sources           []string
	allowInsecureHTTP bool
	client            http.Client
	keys              map[string]ed25519.PublicKey
	onApplyReattach   func(ctx context.Context) error
	onApplied         func(ctx context.Context)

	opMu        sync.Mutex
	mu          sync.RWMutex
	checkedAt   time.Time
	checkSource string
	lastErr     string
	reattachErr string
	latest      *HostUIEntry
	signedRaw   []byte
}

func (m *HostUIManager) SetReattachError(err error) {
	if m == nil {
		return
	}
	m.mu.Lock()
	if err != nil {
		m.reattachErr = err.Error()
	} else {
		m.reattachErr = ""
	}
	m.mu.Unlock()
}

func (m *HostUIManager) pinDataDirLocked() {
	if m.dataDir == "" || m.pinnedRealDir != "" {
		return
	}
	root, real, info, err := openPinnedHostUIDataRoot(m.dataDir)
	if err != nil {
		return
	}
	root.Close()
	m.pinnedRealDir = real
	m.pinnedInfo = info
}

func NewHostUIManager(cfg HostUIOptions) *HostUIManager {
	m := &HostUIManager{
		dataDir:           strings.TrimSpace(cfg.DataDir),
		coreVersion:       strings.TrimPrefix(strings.TrimSpace(cfg.CoreVersion), "v"),
		releaseTag:        strings.TrimSpace(cfg.ReleaseTag),
		allowInsecureHTTP: cfg.AllowInsecureHTTP,
		onApplyReattach:   cfg.OnApplyReattach,
		onApplied:         cfg.OnApplied,
	}
	m.pinDataDirLocked()
	if m.releaseTag == "" {
		m.releaseTag = hostUIDefaultReleaseTag
	}
	if len(cfg.OfficialKeys) > 0 {
		m.keys = make(map[string]ed25519.PublicKey, len(cfg.OfficialKeys))
		for id, key := range cfg.OfficialKeys {
			m.keys[id] = append(ed25519.PublicKey(nil), key...)
		}
	} else {
		m.keys = DefaultHostUIKeys()
	}
	if cfg.HTTPClient != nil {
		m.client = *cfg.HTTPClient
	}
	if m.client.CheckRedirect == nil {
		m.client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
			if len(via) >= 10 {
				return errors.New("host-ui 下载重定向次数过多")
			}
			if !m.validURL(req.URL) {
				return errors.New("host-ui 下载拒绝不安全的重定向目标")
			}
			return nil
		}
	}
	repo := strings.TrimSpace(cfg.Repo)
	if repo == "" {
		if envRepo := strings.TrimSpace(os.Getenv("EKD_UPDATE_REPO")); hostUIRepoPattern.MatchString(envRepo) {
			repo = envRepo
		}
	}
	if repo == "" {
		repo = hostUIDefaultRepo
	}
	mirror := strings.TrimRight(strings.TrimSpace(cfg.MirrorReleaseBaseURL), "/")
	if mirror == "" && strings.TrimSpace(cfg.ReleaseBaseURL) == "" {
		if envMirror := strings.TrimRight(strings.TrimSpace(os.Getenv("EKD_UPDATE_MIRROR_BASE")), "/"); envMirror != "" {
			mirror = envMirror
		}
	}
	if mirror != "" {
		m.sources = append(m.sources, mirror)
	} else if strings.TrimSpace(cfg.ReleaseBaseURL) == "" {
		m.sources = append(m.sources, fmt.Sprintf("%s/%s/-/releases", hostUIDefaultCNBBase, repo))
	}
	if primary := strings.TrimRight(strings.TrimSpace(cfg.ReleaseBaseURL), "/"); primary != "" {
		m.sources = append(m.sources, primary)
	} else {
		m.sources = append(m.sources, fmt.Sprintf("%s/%s/releases", hostUIDefaultGitHubBase, repo))
	}
	return m
}

func (m *HostUIManager) validURL(u *url.URL) bool {
	if u == nil {
		return false
	}
	if u.Scheme == "https" {
		return u.Host != ""
	}
	if u.Scheme == "http" && m.allowInsecureHTTP {
		host := strings.ToLower(u.Hostname())
		return host == "127.0.0.1" || host == "localhost" || host == "::1"
	}
	return false
}

func (m *HostUIManager) assetURL(base, asset string) (string, error) {
	raw := strings.TrimRight(base, "/") + "/download/" + url.PathEscape(m.releaseTag) + "/" + url.PathEscape(asset)
	u, err := url.Parse(raw)
	if err != nil || !m.validURL(u) {
		return "", errors.New("host-ui 更新源地址无效")
	}
	return u.String(), nil
}

func (m *HostUIManager) resolveCurrentAssets() (HostUIAssets, error) {
	if m.dataDir == "" {
		return resolveEmbeddedHostUIAssets("")
	}
	dataRoot, real, curInfo, err := openPinnedHostUIDataRoot(m.dataDir)
	if err != nil {
		if os.IsNotExist(err) {
			return resolveEmbeddedHostUIAssets("")
		}
		return resolveEmbeddedHostUIAssets(err.Error() + "，已回退内嵌版本")
	}
	defer dataRoot.Close()
	if m.pinnedRealDir != "" {
		if real != m.pinnedRealDir || (m.pinnedInfo != nil && !os.SameFile(m.pinnedInfo, curInfo)) {
			return resolveEmbeddedHostUIAssets("数据目录或祖先路径被重定向，已回退内嵌版本")
		}
	}
	return resolveHostUIAssetsFromRoot(dataRoot, m.coreVersion, m.keys)
}

func (m *HostUIManager) Status() HostUIStatus {
	resolved, err := m.resolveCurrentAssets()
	status := HostUIStatus{
		Source:         resolved.Source,
		ActiveVersion:  resolved.Version,
		ActiveDigest:   resolved.ContentDigest,
		FallbackReason: resolved.FallbackReason,
		CoreCompatible: true,
	}
	if err != nil {
		status.Error = err.Error()
	}
	m.mu.RLock()
	defer m.mu.RUnlock()
	if !m.checkedAt.IsZero() {
		status.CheckedAt = m.checkedAt.UTC().Format(time.RFC3339)
	}
	status.CheckSource = m.checkSource
	if m.lastErr != "" {
		status.Error = m.lastErr
	}
	if m.reattachErr != "" {
		status.ReattachError = m.reattachErr
	}
	if m.latest != nil {
		status.LatestVersion = m.latest.Version
		status.MinCoreVersion = m.latest.MinCoreVersion
		status.CoreCompatible = hostUICoreCompatible(m.coreVersion, m.latest.MinCoreVersion)
		status.ArchiveBytes = m.latest.ArchiveBytes
		status.PublishedAt = m.latest.PublishedAt
		status.ReleaseNotes = m.latest.ReleaseNotes
		if status.CoreCompatible && m.latest.ContentDigest != resolved.ContentDigest {
			if resolved.Source == "embedded" || compareHostUIVersionNewer(m.latest.Version, resolved.Version) {
				status.UpdateAvailable = true
			}
		}
	}
	return status
}

func compareHostUIVersionNewer(candidate, current string) bool {
	cmp, ok := compareHostUISemver(candidate, current)
	if !ok {
		return candidate != current
	}
	return cmp > 0
}

func (m *HostUIManager) Check(ctx context.Context) (HostUIStatus, error) {
	m.opMu.Lock()
	defer m.opMu.Unlock()
	entry, signedRaw, source, err := m.fetchManifestWithFallback(ctx)
	m.mu.Lock()
	m.checkedAt = time.Now().UTC()
	if err != nil {
		m.lastErr = err.Error()
		m.mu.Unlock()
		return m.Status(), err
	}
	m.lastErr = ""
	m.checkSource = source
	m.latest = &entry
	m.signedRaw = signedRaw
	m.mu.Unlock()
	return m.Status(), nil
}

func (m *HostUIManager) fetchManifestWithFallback(ctx context.Context) (HostUIEntry, []byte, string, error) {
	var firstErr error
	for _, base := range m.sources {
		reqURL, err := m.assetURL(base, hostUIManifestAssetName)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		perCtx, cancel := context.WithTimeout(ctx, hostUICheckTimeout)
		req, err := http.NewRequestWithContext(perCtx, http.MethodGet, reqURL, nil)
		if err != nil {
			cancel()
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		resp, err := m.client.Do(req)
		if err != nil {
			cancel()
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, hostUIMaxManifestBytes+1))
		resp.Body.Close()
		cancel()
		if resp.StatusCode != http.StatusOK {
			if firstErr == nil {
				firstErr = fmt.Errorf("host-ui 清单服务返回 HTTP %d", resp.StatusCode)
			}
			continue
		}
		if readErr != nil || len(body) > hostUIMaxManifestBytes {
			if firstErr == nil {
				firstErr = errors.New("无法读取 host-ui 清单或文件过大")
			}
			continue
		}
		entry, verifyErr := verifySignedHostUIManifest(body, m.keys)
		if verifyErr != nil {
			if firstErr == nil {
				firstErr = verifyErr
			}
			continue
		}
		return entry, body, base, nil
	}
	if firstErr == nil {
		firstErr = errors.New("未配置有效的 host-ui 更新源")
	}
	return HostUIEntry{}, nil, "", firstErr
}

func (m *HostUIManager) withHostUIDirLock(fn func() error) error {
	if dataRoot, realDir, _, rootErr := openPinnedHostUIDataRoot(m.dataDir); rootErr == nil {
		dataRoot.Close()
		lock := hostUIDirMutex(realDir)
		lock.Lock()
		defer lock.Unlock()
	}
	return fn()
}

// Apply downloads, verifies, atomically activates the latest signed host-ui
// bundle (rolling back cleanly on any failure), and triggers re-attach so the
// host reloads via bootstrap.js's idempotent replacement path.
func (m *HostUIManager) Apply(ctx context.Context) (HostUIStatus, error) {
	if m.dataDir == "" {
		return m.Status(), errors.New("缺少数据目录，无法安装外部 host-ui 资源包")
	}
	m.opMu.Lock()
	defer m.opMu.Unlock()

	m.mu.RLock()
	entryPtr := m.latest
	signedRaw := m.signedRaw
	m.mu.RUnlock()

	if entryPtr == nil || len(signedRaw) == 0 {
		fetched, raw, source, err := m.fetchManifestWithFallback(ctx)
		if err != nil {
			return m.Status(), err
		}
		entryPtr = &fetched
		signedRaw = raw
		m.mu.Lock()
		m.checkedAt = time.Now().UTC()
		m.checkSource = source
		m.latest = &fetched
		m.signedRaw = raw
		m.lastErr = ""
		m.mu.Unlock()
	}
	entry := *entryPtr
	if !hostUICoreCompatible(m.coreVersion, entry.MinCoreVersion) {
		return m.Status(), fmt.Errorf("该 host-ui 资源包需要核心版本 >= %s", entry.MinCoreVersion)
	}
	archiveBytes, err := m.downloadArchiveWithFallback(ctx, entry)
	if err != nil {
		return m.Status(), err
	}
	files, err := extractVerifiedHostUIZip(archiveBytes, entry.ContentDigest)
	if err != nil {
		return m.Status(), err
	}
	expectedManifestSHA := hostUIManifestSHA256(signedRaw)
	var hadActive bool
	var prevResolved HostUIAssets
	if err := m.withHostUIDirLock(func() error {
		prevResolved, _ = ResolveHostUIAssets(m.dataDir, m.coreVersion, m.keys)
		var commitErr error
		hadActive, commitErr = m.commitActiveBundle(signedRaw, files, &prevResolved)
		if commitErr != nil {
			return commitErr
		}
		resolved, resErr := ResolveHostUIAssets(m.dataDir, m.coreVersion, m.keys)
		if resErr != nil || !sameHostUIBundle(resolved, entry.Version, entry.ContentDigest, expectedManifestSHA) {
			if rbErr := m.rollbackAndVerifyLocked(hadActive, prevResolved); rbErr != nil {
				return fmt.Errorf("新 host-ui 资源包激活后校验失败，且回滚旧文件失败：%w", rbErr)
			}
			return errors.New("新 host-ui 资源包激活后校验失败，已自动回退")
		}
		return nil
	}); err != nil {
		return m.Status(), err
	}
	var reattachErr error
	var bound bool
	if m.onApplyReattach != nil {
		previousAttach := ReadAttachState(m.dataDir)["at"]
		// Detach from the caller HTTP request context: when hostui.apply is
		// invoked through the existing host bridge, bootstrap.js closes old bridge
		// connections while swapping in the new bridge, which cancels the caller's
		// HTTP context mid-reattach. Release the directory mutex before calling
		// reattach so QuarantineFailedHostUIBundle cannot deadlock on the same lock.
		reattachCtx, reattachCancel := context.WithTimeout(withHostUIApplyReattach(context.WithoutCancel(ctx)), 45*time.Second)
		reattachErr = m.onApplyReattach(reattachCtx)
		reattachCancel()
		state := ReadAttachState(m.dataDir)
		stamp, _ := state["at"].(string)
		bound = stamp != "" && stamp != previousAttach && state["status"] == "installed" &&
			state["corePid"] == float64(corePID(m.dataDir))
	}
	// All reattach outcomes share one locked inspection of disk state so a valid
	// replacement bundle (even one sharing identical asset bytes under a different
	// signed version/manifest) is never overwritten by rollback or misreported as
	// this Apply succeeding.
	var finalErr error
	var needRollbackReattach bool
	_ = m.withHostUIDirLock(func() error {
		diskResolved, diskErr := ResolveHostUIAssets(m.dataDir, m.coreVersion, m.keys)
		sameCommitted := diskErr == nil && sameHostUIBundle(diskResolved, entry.Version, entry.ContentDigest, expectedManifestSHA)
		if diskErr == nil && diskResolved.Source == "hot-update" && !sameCommitted {
			replaceErr := errors.New("新 host-ui 资源包在重接期间已被另一个外部资源包替换，不能视为本次安装成功")
			if reattachErr != nil {
				finalErr = errors.Join(reattachErr, replaceErr)
			} else {
				finalErr = replaceErr
			}
			return nil
		}
		if reattachErr == nil && sameCommitted {
			if bound {
				m.cleanupPreviousBundle()
			}
			return nil
		}
		rbFileErr := m.rollbackAndVerifyLocked(hadActive, prevResolved)
		if reattachErr != nil {
			if rbFileErr != nil {
				finalErr = fmt.Errorf("新 host-ui 资源包接入宿主失败，且回退恢复旧界面包也失败：%w", errors.Join(reattachErr, fmt.Errorf("回退恢复旧界面包文件失败：%w", rbFileErr)))
				return nil
			}
			needRollbackReattach = true
			finalErr = fmt.Errorf("新 host-ui 资源包接入宿主失败，已自动回退：%w", reattachErr)
			return nil
		}
		baseErr := errors.New("新 host-ui 资源包在重接期间被隔离，不能视为安装成功")
		if rbFileErr != nil {
			finalErr = fmt.Errorf("%w，且回退恢复旧界面包失败：%v", baseErr, rbFileErr)
			return nil
		}
		if hadActive && prevResolved.Source == "hot-update" {
			needRollbackReattach = true
			finalErr = errors.New("新 host-ui 资源包在重接期间被隔离，已自动回退到先前外部资源包")
		} else {
			finalErr = errors.New("新 host-ui 资源包在重接期间被隔离，已自动回退到内嵌界面")
		}
		return nil
	})
	if finalErr != nil {
		if needRollbackReattach && m.onApplyReattach != nil {
			rbCtx, rbCancel := context.WithTimeout(withHostUIRollbackReattach(context.WithoutCancel(ctx)), 45*time.Second)
			if rbErr := m.onApplyReattach(rbCtx); rbErr != nil {
				if reattachErr != nil {
					finalErr = fmt.Errorf("新 host-ui 资源包接入宿主失败，且回退恢复旧界面包也失败：%w", errors.Join(reattachErr, fmt.Errorf("回退恢复旧界面包接入失败：%w", rbErr)))
				} else {
					finalErr = errors.Join(finalErr, fmt.Errorf("回退恢复旧界面包接入失败：%w", rbErr))
				}
			}
			rbCancel()
		}
		m.SetReattachError(finalErr)
		if m.onApplied != nil {
			m.onApplied(context.WithoutCancel(ctx))
		}
		return m.Status(), finalErr
	}
	if m.onApplyReattach != nil {
		m.SetReattachError(nil)
	}
	if m.onApplied != nil {
		m.onApplied(context.WithoutCancel(ctx))
	}
	return m.Status(), nil
}

// Reset removes the external hot-updated host-ui bundle so the core falls back
// immediately to its compiled embedded assets and triggers re-attach.
func (m *HostUIManager) Reset(ctx context.Context) (HostUIStatus, error) {
	if m.dataDir == "" {
		return m.Status(), nil
	}
	m.opMu.Lock()
	defer m.opMu.Unlock()
	hadActive := false
	backupName := ""
	if err := m.withHostUIDirLock(func() error {
		hostRoot, err := m.openSafeHostUIRootLocked(false)
		if err != nil {
			return err
		}
		if hostRoot == nil {
			return nil
		}
		defer hostRoot.Close()
		if err := ensureNoSymlinkInRoot(hostRoot, "active"); err != nil {
			return err
		}
		if _, statErr := hostRoot.Lstat("active"); statErr == nil {
			hadActive = true
			backupName = fmt.Sprintf("reset-backup-%d", time.Now().UTC().UnixNano())
			if err := hostRoot.Rename("active", backupName); err != nil {
				return err
			}
		} else if !os.IsNotExist(statErr) {
			return statErr
		}
		return nil
	}); err != nil {
		return m.Status(), err
	}
	if m.onApplyReattach != nil {
		reattachCtx, reattachCancel := context.WithTimeout(context.WithoutCancel(ctx), 45*time.Second)
		reattachErr := m.onApplyReattach(reattachCtx)
		reattachCancel()
		if reattachErr != nil {
			var restoreErr error
			if hadActive && backupName != "" {
				// A nil rbRoot or a symlink guard failure means the backup could not
				// be verified, not that nothing needs restoring: only an explicit
				// successful rename may leave restoreErr nil.
				restoreErr = m.withHostUIDirLock(func() error {
					rbRoot, openErr := m.openSafeHostUIRootLocked(false)
					if openErr != nil {
						return fmt.Errorf("恢复原外部界面包前无法重新打开 host-ui 目录：%w", openErr)
					}
					if rbRoot == nil {
						return errors.New("恢复原外部界面包前无法重新打开 host-ui 目录")
					}
					defer rbRoot.Close()
					if symErr := ensureNoSymlinkInRoot(rbRoot, "active"); symErr != nil {
						return fmt.Errorf("恢复原外部界面包被目录校验拒绝：%w", symErr)
					}
					if symErr := ensureNoSymlinkInRoot(rbRoot, backupName); symErr != nil {
						return fmt.Errorf("恢复原外部界面包被目录校验拒绝：%w", symErr)
					}
					_ = rbRoot.RemoveAll("active")
					if renErr := rbRoot.Rename(backupName, "active"); renErr != nil {
						return fmt.Errorf("恢复原外部界面包失败：%w", renErr)
					}
					return nil
				})
			}
			finalErr := reattachErr
			if restoreErr != nil {
				finalErr = errors.Join(reattachErr, fmt.Errorf("恢复原外部界面包失败：%w", restoreErr))
			} else if hadActive {
				rbCtx, rbCancel := context.WithTimeout(withHostUIRollbackReattach(context.WithoutCancel(ctx)), 45*time.Second)
				rbErr := m.onApplyReattach(rbCtx)
				rbCancel()
				if rbErr != nil {
					finalErr = errors.Join(finalErr, fmt.Errorf("回退恢复原外部界面包接入失败：%w", rbErr))
				}
			}
			m.SetReattachError(finalErr)
			if m.onApplied != nil {
				m.onApplied(context.WithoutCancel(ctx))
			}
			return m.Status(), fmt.Errorf("重置回内嵌界面包接入宿主失败：%w", finalErr)
		}
		m.SetReattachError(nil)
	}
	_ = m.withHostUIDirLock(func() error {
		if cleanRoot, openErr := m.openSafeHostUIRootLocked(false); openErr == nil && cleanRoot != nil {
			if backupName != "" && ensureNoSymlinkInRoot(cleanRoot, backupName) == nil {
				_ = cleanRoot.RemoveAll(backupName)
			}
			if ensureNoSymlinkInRoot(cleanRoot, "previous") == nil {
				_ = cleanRoot.RemoveAll("previous")
			}
			if ensureNoSymlinkInRoot(cleanRoot, hostUIFailedMarkerName) == nil {
				_ = cleanRoot.Remove(hostUIFailedMarkerName)
			}
			cleanRoot.Close()
		}
		return nil
	})
	if m.onApplied != nil {
		m.onApplied(context.WithoutCancel(ctx))
	}
	return m.Status(), nil
}

func (m *HostUIManager) downloadArchiveWithFallback(ctx context.Context, entry HostUIEntry) ([]byte, error) {
	var firstErr error
	for _, base := range m.sources {
		reqURL, err := m.assetURL(base, entry.Archive)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		perCtx, cancel := context.WithTimeout(ctx, hostUIDownloadTimeout)
		req, err := http.NewRequestWithContext(perCtx, http.MethodGet, reqURL, nil)
		if err != nil {
			cancel()
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		resp, err := m.client.Do(req)
		if err != nil {
			cancel()
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, hostUIMaxArchiveBytes+1))
		resp.Body.Close()
		cancel()
		if resp.StatusCode != http.StatusOK {
			if firstErr == nil {
				firstErr = fmt.Errorf("下载 host-ui 压缩包返回 HTTP %d", resp.StatusCode)
			}
			continue
		}
		if readErr != nil || int64(len(body)) != entry.ArchiveBytes {
			if firstErr == nil {
				firstErr = errors.New("host-ui 压缩包大小与签名清单不匹配")
			}
			continue
		}
		sum := sha256.Sum256(body)
		if hex.EncodeToString(sum[:]) != entry.ArchiveSHA256 {
			if firstErr == nil {
				firstErr = errors.New("host-ui 压缩包 SHA-256 校验失败")
			}
			continue
		}
		return body, nil
	}
	if firstErr == nil {
		firstErr = errors.New("无法下载 host-ui 资源包")
	}
	return nil, firstErr
}

func extractVerifiedHostUIZip(archive []byte, expectedDigest string) (map[string][]byte, error) {
	zr, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil {
		return nil, errors.New("host-ui 压缩包格式无效")
	}
	allowed := make(map[string]bool, len(hostUIRequiredFiles))
	for _, name := range hostUIRequiredFiles {
		allowed[name] = true
	}
	files := make(map[string][]byte, len(hostUIRequiredFiles))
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
		data, readErr := io.ReadAll(io.LimitReader(rc, hostUIMaxSingleFileBytes+1))
		rc.Close()
		if readErr != nil || len(data) == 0 || int64(len(data)) > hostUIMaxSingleFileBytes {
			return nil, fmt.Errorf("host-ui 文件内容无效或超限：%s", clean)
		}
		total += int64(len(data))
		if total > hostUIMaxExtractedBytes {
			return nil, errors.New("host-ui 解压总大小超出限制")
		}
		files[clean] = data
	}
	for _, req := range hostUIRequiredFiles {
		if _, ok := files[req]; !ok {
			return nil, fmt.Errorf("host-ui 压缩包缺少必需文件：%s", req)
		}
	}
	if HostUIContentDigest(files) != expectedDigest {
		return nil, errors.New("host-ui 内容摘要与签名清单不匹配")
	}
	return files, nil
}

func (m *HostUIManager) openSafeHostUIRootLocked(create bool) (*os.Root, error) {
	dataRoot, real, curInfo, err := openPinnedHostUIDataRoot(m.dataDir)
	if err != nil {
		return nil, fmt.Errorf("拒绝操作 host-ui：%w", err)
	}
	defer dataRoot.Close()
	if m.pinnedRealDir != "" {
		if real != m.pinnedRealDir || (m.pinnedInfo != nil && !os.SameFile(m.pinnedInfo, curInfo)) {
			return nil, errors.New("数据目录或祖先路径被重定向，拒绝操作 host-ui")
		}
	} else {
		m.pinnedRealDir = real
		m.pinnedInfo = curInfo
	}
	if hst, err := dataRoot.Lstat("host-ui"); err != nil {
		if os.IsNotExist(err) {
			if !create {
				return nil, nil
			}
			if mkErr := dataRoot.Mkdir("host-ui", 0o700); mkErr != nil {
				return nil, mkErr
			}
		} else {
			return nil, err
		}
	} else if hst.Mode()&os.ModeSymlink != 0 || !hst.IsDir() {
		return nil, errors.New("host-ui 根目录不能是符号链接或非目录")
	}
	hostRoot, err := dataRoot.OpenRoot("host-ui")
	if err != nil {
		return nil, err
	}
	return hostRoot, nil
}

func ensureNoSymlinkInRoot(root *os.Root, name string) error {
	st, err := root.Lstat(name)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	if st.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("拒绝沿符号链接操作：%s", name)
	}
	return nil
}

func (m *HostUIManager) commitActiveBundle(signedRaw []byte, files map[string][]byte, prevResolved *HostUIAssets) (bool, error) {
	hostRoot, err := m.openSafeHostUIRootLocked(true)
	if err != nil {
		return false, err
	}
	hostRootClosed := false
	closeHostRoot := func() {
		if !hostRootClosed {
			hostRootClosed = true
			_ = hostRoot.Close()
		}
	}
	defer closeHostRoot()
	if err := ensureNoSymlinkInRoot(hostRoot, "active"); err != nil {
		return false, err
	}
	if err := ensureNoSymlinkInRoot(hostRoot, "previous"); err != nil {
		return false, err
	}

	stagingName := fmt.Sprintf("staging-%d", time.Now().UTC().UnixNano())
	if err := hostRoot.Mkdir(stagingName, 0o700); err != nil {
		return false, err
	}
	stagingCleaned := false
	defer func() {
		if !stagingCleaned {
			_ = hostRoot.RemoveAll(stagingName)
		}
	}()
	stagingRoot, err := hostRoot.OpenRoot(stagingName)
	if err != nil {
		return false, err
	}
	if err := stagingRoot.WriteFile(hostUIManifestAssetName, signedRaw, 0o600); err != nil {
		stagingRoot.Close()
		return false, err
	}
	if err := stagingRoot.Mkdir("files", 0o700); err != nil {
		stagingRoot.Close()
		return false, err
	}
	for rel, data := range files {
		dest := "files/" + rel
		if dir := path.Dir(dest); dir != "." && dir != "" {
			if err := stagingRoot.MkdirAll(dir, 0o700); err != nil {
				stagingRoot.Close()
				return false, err
			}
		}
		if err := stagingRoot.WriteFile(dest, data, 0o600); err != nil {
			stagingRoot.Close()
			return false, err
		}
	}
	if err := stagingRoot.Close(); err != nil {
		return false, err
	}

	backup, _ := resolveHostUIBundle(hostRoot, "previous", m.coreVersion, m.keys)
	keepPrevious := backup.Source == "hot-update"
	if keepPrevious {
		*prevResolved = backup
	}
	hadActive := keepPrevious
	retired := "previous"
	if _, err := hostRoot.Lstat("active"); err == nil {
		hadActive = true
		if keepPrevious {
			retired = stagingName + "-retired"
		} else if err := hostRoot.RemoveAll(retired); err != nil {
			return false, err
		}
		if err := hostRoot.Rename("active", retired); err != nil {
			return false, err
		}
	} else if !os.IsNotExist(err) {
		return false, err
	}
	if err := hostRoot.Rename(stagingName, "active"); err != nil {
		_ = hostRoot.RemoveAll(stagingName)
		stagingCleaned = true
		if retired != "previous" {
			return false, errors.Join(err, hostRoot.Rename(retired, "active"))
		}
		closeHostRoot()
		if rbErr := m.rollbackAndVerifyLocked(hadActive, *prevResolved); rbErr != nil {
			return false, fmt.Errorf("切换新 host-ui 目录失败（%w），且校验恢复旧目录失败：%v", err, rbErr)
		}
		return false, err
	}
	stagingCleaned = true
	if retired != "previous" {
		_ = hostRoot.RemoveAll(retired)
	}
	return hadActive, nil
}

func (m *HostUIManager) verifyPreviousBackupLocked(hostRoot *os.Root, prevResolved HostUIAssets) error {
	if err := ensureNoSymlinkInRoot(hostRoot, "previous"); err != nil {
		return err
	}
	prevRoot, err := openVerifiedSubRoot(hostRoot, "previous")
	if err != nil {
		return fmt.Errorf("校验回滚备份目录 previous 失败：%w", err)
	}
	defer prevRoot.Close()
	if prevResolved.Source != "hot-update" {
		return nil
	}
	st, err := prevRoot.Lstat(hostUIManifestAssetName)
	if err != nil || !st.Mode().IsRegular() {
		return errors.New("回滚备份目录 previous 缺少有效签名清单")
	}
	rawManifest, err := prevRoot.ReadFile(hostUIManifestAssetName)
	if err != nil {
		return fmt.Errorf("读取回滚备份签名清单失败：%w", err)
	}
	keys := m.keys
	if len(keys) == 0 {
		keys = DefaultHostUIKeys()
	}
	entry, err := verifySignedHostUIManifest(rawManifest, keys)
	if err != nil {
		return fmt.Errorf("回滚备份签名校验失败：%w", err)
	}
	if !hostUICoreCompatible(m.coreVersion, entry.MinCoreVersion) {
		return fmt.Errorf("回滚备份与当前核心版本 %s 不兼容", m.coreVersion)
	}
	files, err := readVerifiedHostUIRoot(prevRoot)
	if err != nil {
		return fmt.Errorf("回滚备份资源文件不完整：%w", err)
	}
	digest := HostUIContentDigest(files)
	if digest != entry.ContentDigest ||
		(prevResolved.ContentDigest != "" && digest != prevResolved.ContentDigest) ||
		(prevResolved.Version != "" && entry.Version != prevResolved.Version) ||
		(prevResolved.ManifestSHA256 != "" && hostUIManifestSHA256(rawManifest) != prevResolved.ManifestSHA256) {
		return errors.New("回滚备份内容或版本身份不匹配，拒绝替换当前目录")
	}
	return nil
}

func (m *HostUIManager) rollbackAndVerifyLocked(hadActive bool, prevResolved HostUIAssets) error {
	if err := m.rollbackActiveBundle(hadActive, prevResolved); err != nil {
		return err
	}
	after, afterErr := ResolveHostUIAssets(m.dataDir, m.coreVersion, m.keys)
	if afterErr != nil {
		return fmt.Errorf("回滚后读取当前界面包失败：%w", afterErr)
	}
	if hadActive && prevResolved.Source == "hot-update" {
		if !sameHostUIBundle(after, prevResolved.Version, prevResolved.ContentDigest, prevResolved.ManifestSHA256) {
			return errors.New("回滚后未能恢复先前的外部 host-ui 资源包身份")
		}
		return nil
	}
	if after.Source != "embedded" {
		return errors.New("回滚后未能恢复内嵌 host-ui 资源包")
	}
	return nil
}

func (m *HostUIManager) rollbackActiveBundle(hadActive bool, prevResolved HostUIAssets) error {
	hostRoot, err := m.openSafeHostUIRootLocked(false)
	if err != nil {
		return err
	}
	if hostRoot == nil {
		return errors.New("无法打开 host-ui 目录执行回滚")
	}
	defer hostRoot.Close()
	if err := ensureNoSymlinkInRoot(hostRoot, "active"); err != nil {
		return err
	}
	if err := ensureNoSymlinkInRoot(hostRoot, "previous"); err != nil {
		return err
	}
	restorePrev := hadActive && prevResolved.Source == "hot-update"
	if restorePrev {
		if err := m.verifyPreviousBackupLocked(hostRoot, prevResolved); err != nil {
			return err
		}
	}
	if err := hostRoot.RemoveAll("active"); err != nil && !os.IsNotExist(err) {
		return fmt.Errorf("移除失败的外部 host-ui 目录失败：%w", err)
	}
	if restorePrev {
		if err := hostRoot.Rename("previous", "active"); err != nil {
			return fmt.Errorf("还原 previous 目录到 active 失败：%w", err)
		}
	} else if hadActive {
		_ = hostRoot.RemoveAll("previous")
	}
	return nil
}

func (m *HostUIManager) cleanupPreviousBundle() {
	hostRoot, err := m.openSafeHostUIRootLocked(false)
	if err != nil || hostRoot == nil {
		return
	}
	defer hostRoot.Close()
	if ensureNoSymlinkInRoot(hostRoot, "previous") == nil {
		_ = hostRoot.RemoveAll("previous")
	}
	if ensureNoSymlinkInRoot(hostRoot, hostUIFailedMarkerName) == nil {
		_ = hostRoot.Remove(hostUIFailedMarkerName)
	}
}

package hostui

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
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
	"strings"
	"sync"
	"time"

	"enhancedkimi/internal/webassets"
	officialplugins "enhancedkimi/plugins"
)

const (
	ManifestFormat          = webassets.PluginManifestFormat
	ManifestDomain          = webassets.PluginManifestDomain
	ManifestAssetName       = webassets.PluginManifestAssetName
	hostUIFailedMarkerName  = "failed-bundle.json"
	hostUIDefaultReleaseTag = "plugins-latest"
	hostUIDefaultRepo       = "wssz527/kimicode-plus"
	hostUIDefaultCNBBase    = "https://cnb.cool"
	hostUIDefaultGitHubBase = "https://github.com"
	hostUIMaxManifestBytes  = webassets.MaxPluginManifestBytes
	hostUICheckTimeout      = 8 * time.Second
	hostUIDownloadTimeout   = 60 * time.Second
)

var (
	hostUIRequiredFiles = webassets.HostUIFiles()
	hostUIRepoPattern   = regexp.MustCompile(`^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$`)
)

type Entry = webassets.OfficialHostUIEntry

// Assets holds the resolved host UI script and stylesheet bundle used by
// all three injection paths (macOS inspector, Windows main bridge, Windows CDP).
type Assets struct {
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

// Status is the snapshot exposed to settings and bridge callers.
type Status struct {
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

// Options configures signed host-ui hot-update resolution and fetching.
type Options struct {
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

// EmbeddedSources holds the compiled-in Host UI script strings supplied by
// package desktop's //go:embed assets.
type EmbeddedSources struct {
	BootstrapJS string
	ProviderJS  string
	RendererJS  string
}

var (
	embeddedSourcesMu sync.RWMutex
	embeddedSources   EmbeddedSources

	attachProbeMu     sync.RWMutex
	attachStateReader func(dataDir string) map[string]any
	corePIDReader     func(dataDir string) int
)

// SetEmbeddedSources registers the compiled-in Host UI scripts.
func SetEmbeddedSources(s EmbeddedSources) {
	embeddedSourcesMu.Lock()
	embeddedSources = s
	embeddedSourcesMu.Unlock()
}

func getEmbeddedSources() EmbeddedSources {
	embeddedSourcesMu.RLock()
	s := embeddedSources
	embeddedSourcesMu.RUnlock()
	return s
}

// SetAttachProbe registers callbacks used to verify live attach state after a
// Host UI reattach without importing package desktop.
func SetAttachProbe(readState func(dataDir string) map[string]any, readCorePID func(dataDir string) int) {
	attachProbeMu.Lock()
	attachStateReader = readState
	corePIDReader = readCorePID
	attachProbeMu.Unlock()
}

func readAttachState(dataDir string) map[string]any {
	attachProbeMu.RLock()
	fn := attachStateReader
	attachProbeMu.RUnlock()
	if fn == nil {
		return map[string]any{}
	}
	return fn(dataDir)
}

func readCorePID(dataDir string) int {
	attachProbeMu.RLock()
	fn := corePIDReader
	attachProbeMu.RUnlock()
	if fn == nil {
		return 0
	}
	return fn(dataDir)
}

// SetDefaultKeys registers the trusted Ed25519 public keys used when
// resolving signed host-ui bundles outside a specific Manager instance.
func SetDefaultKeys(keys map[string]ed25519.PublicKey) {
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

// DefaultKeys returns a snapshot of the registered Ed25519 public keys,
// falling back to the compiled official signing keys when no override was set.
func DefaultKeys() map[string]ed25519.PublicKey {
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

func BuildRendererBundle(providerJS, rendererJS string) string {
	return "function(options) {\n" + providerJS + "\n" + rendererJS + "\nreturn installNativeRenderer(options);\n}"
}

func ComputeInjectBundleHash(bootstrap, bundle, moduleJS, css string) string {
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

func ManifestSHA256(raw []byte) string { return webassets.SHA256(raw) }

func sameHostUIBundle(resolved Assets, version, contentDigest, manifestSHA256 string) bool {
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

// ContentDigest computes the deterministic directory digest matching
// plugins.ContentDigest so cmd/plugin-release and desktop verify the exact same hash.
func ContentDigest(files map[string][]byte) string { return webassets.ContentDigest(files) }

func ResolveEmbeddedAssets(fallbackReason string) (Assets, error) {
	assets := webassets.FS()
	moduleBytes, err := fs.ReadFile(assets, "host/enhancement.js")
	if err != nil {
		return Assets{}, err
	}
	cssBytes, err := fs.ReadFile(assets, "host/enhancement.css")
	if err != nil {
		return Assets{}, err
	}
	emb := getEmbeddedSources()
	files := map[string][]byte{
		"renderer.js":          []byte(emb.RendererJS),
		"provider_enhance.js":  []byte(emb.ProviderJS),
		"host/enhancement.js":  moduleBytes,
		"host/enhancement.css": cssBytes,
	}
	bundle := BuildRendererBundle(emb.ProviderJS, emb.RendererJS)
	return Assets{
		Source:         "embedded",
		Version:        webassets.EmbeddedHostUIVersion,
		RendererJS:     emb.RendererJS,
		ProviderJS:     emb.ProviderJS,
		ModuleJS:       string(moduleBytes),
		CSS:            string(cssBytes),
		RendererBundle: bundle,
		BundleHash:     ComputeInjectBundleHash(emb.BootstrapJS, bundle, string(moduleBytes), string(cssBytes)),
		ContentDigest:  ContentDigest(files),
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
	// hostUIDirLocks serializes QuarantineFailedBundle, Apply's disk commit
	// and Reset on the same <realDir>/host-ui, so a quarantine running after an
	// Apply's reattach can never RemoveAll a bundle a concurrent Apply installed.
	hostUIDirLocksMu sync.Mutex
	hostUIDirLocks   = map[string]*sync.Mutex{}
)

func DirMutex(realDir string) *sync.Mutex {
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

// QuarantineFailedBundle isolates an external host-ui bundle that failed
// during live host injection (e.g., an offline-applied bundle whose script threw
// on startup), records the failure reason for Status/FallbackReason, and removes
// `active` when it matches failedDigest so future resolves fall back to embedded.
// The per-directory mutex keeps the digest check, the RemoveAll and the marker
// write serial against Apply's commit, so a quarantine triggered after a
// reattach failure can never delete a bundle a concurrent Apply activated.
func QuarantineFailedBundle(dataDir, failedDigest, reason string) error {
	if strings.TrimSpace(dataDir) == "" {
		return nil
	}
	dataRoot, realDir, _, err := openPinnedHostUIDataRoot(dataDir)
	if err != nil {
		return err
	}
	defer dataRoot.Close()
	lock := DirMutex(realDir)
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
			if files, readErr := readVerifiedHostUIRoot(activeRoot); readErr != nil || ContentDigest(files) == failedDigest {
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

// ResolveAssets loads the verified active external host-ui hot-update
// bundle only when it is newer than the embedded Host UI, validly Ed25519-signed,
// intact on disk and compatible with coreVersion; otherwise it falls back cleanly
// to the embedded assets.
func ResolveAssets(dataDir, coreVersion string, keys map[string]ed25519.PublicKey) (Assets, error) {
	if strings.TrimSpace(dataDir) == "" {
		return ResolveEmbeddedAssets("")
	}
	return resolveHostUIAssets(dataDir, coreVersion, keys)
}

func resolveHostUIAssets(dataDir, coreVersion string, keys map[string]ed25519.PublicKey) (Assets, error) {
	dataRoot, realDir, _, err := openPinnedHostUIDataRoot(dataDir)
	if err != nil {
		if os.IsNotExist(err) {
			return ResolveEmbeddedAssets("")
		}
		return ResolveEmbeddedAssets(err.Error() + "，已回退内嵌版本")
	}
	defer dataRoot.Close()
	lock := DirMutex(realDir)
	lock.Lock()
	defer lock.Unlock()
	return resolveHostUIAssetsFromRoot(dataRoot, coreVersion, keys)
}

func resolveHostUIAssetsFromRoot(dataRoot *os.Root, coreVersion string, keys map[string]ed25519.PublicKey) (Assets, error) {
	hostRoot, err := openVerifiedSubRoot(dataRoot, "host-ui")
	if err != nil {
		if os.IsNotExist(err) {
			return ResolveEmbeddedAssets("")
		}
		if errors.Is(err, os.ErrNotExist) || strings.Contains(err.Error(), "符号链接") || strings.Contains(err.Error(), "被替换") {
			return ResolveEmbeddedAssets("外部 host-ui 根目录无效，已回退内嵌版本")
		}
		return ResolveEmbeddedAssets("无法打开外部 host-ui 根目录，已回退内嵌版本")
	}
	defer hostRoot.Close()
	return resolveHostUIBundle(hostRoot, "active", coreVersion, keys)
}

func resolveHostUIBundle(hostRoot *os.Root, name, coreVersion string, keys map[string]ed25519.PublicKey) (Assets, error) {
	activeRoot, err := openVerifiedSubRoot(hostRoot, name)
	if err != nil {
		if os.IsNotExist(err) {
			return ResolveEmbeddedAssets(readHostUIFailedReason(hostRoot))
		}
		return ResolveEmbeddedAssets("外部 host-ui 目录无效，已回退内嵌版本")
	}
	defer func() {
		if activeRoot != nil {
			activeRoot.Close()
		}
	}()
	if st, err := activeRoot.Lstat(ManifestAssetName); err != nil {
		if os.IsNotExist(err) {
			return ResolveEmbeddedAssets("")
		}
		return ResolveEmbeddedAssets("无法读取外部 host-ui 签名清单，已回退内嵌版本")
	} else if st.Size() <= 0 || st.Size() > hostUIMaxManifestBytes {
		return ResolveEmbeddedAssets("外部 host-ui 签名清单文件无效，已回退内嵌版本")
	} else if !st.Mode().IsRegular() {
		return ResolveEmbeddedAssets("外部 host-ui 签名清单文件无效，已回退内嵌版本")
	}
	rawManifest, err := readVerifiedRegularFile(activeRoot, ManifestAssetName, hostUIMaxManifestBytes)
	if err != nil {
		if os.IsNotExist(err) {
			return ResolveEmbeddedAssets("")
		}
		return ResolveEmbeddedAssets("无法读取外部 host-ui 签名清单，已回退内嵌版本")
	}
	if len(keys) == 0 {
		keys = DefaultKeys()
	}
	entry, err := verifySignedHostUIManifest(rawManifest, keys)
	if err != nil {
		return ResolveEmbeddedAssets("外部 host-ui 签名校验失败，已回退内嵌版本：" + err.Error())
	}
	if !CoreCompatible(coreVersion, entry.MinCoreVersion) {
		return ResolveEmbeddedAssets(fmt.Sprintf("外部 host-ui 需要核心版本 >= %s，已回退内嵌版本", entry.MinCoreVersion))
	}
	if !CompareVersionNewer(entry.Version, webassets.EmbeddedHostUIVersion) {
		reason := fmt.Sprintf("外部 host-ui 版本 %s 不高于内嵌版本 %s，已回退内嵌版本", entry.Version, webassets.EmbeddedHostUIVersion)
		if err := activeRoot.Close(); err != nil {
			reason += "；清理陈旧包失败：" + err.Error()
		} else {
			activeRoot = nil
			if err := RemoveStaleBundle(hostRoot, name, rawManifest, entry.ContentDigest); err != nil {
				reason += "；清理陈旧包失败：" + err.Error()
			}
		}
		return ResolveEmbeddedAssets(reason)
	}
	files, err := readVerifiedHostUIRoot(activeRoot)
	if err != nil {
		return ResolveEmbeddedAssets("外部 host-ui 资源文件不完整，已回退内嵌版本：" + err.Error())
	}
	digest := ContentDigest(files)
	if digest != entry.ContentDigest {
		return ResolveEmbeddedAssets("外部 host-ui 内容摘要与签名清单不匹配，已回退内嵌版本")
	}
	rendererJS := string(files["renderer.js"])
	providerJS := string(files["provider_enhance.js"])
	moduleJS := string(files["host/enhancement.js"])
	css := string(files["host/enhancement.css"])
	bundle := BuildRendererBundle(providerJS, rendererJS)
	return Assets{
		Source:         "hot-update",
		Version:        entry.Version,
		RendererJS:     rendererJS,
		ProviderJS:     providerJS,
		ModuleJS:       moduleJS,
		CSS:            css,
		RendererBundle: bundle,
		BundleHash:     ComputeInjectBundleHash(getEmbeddedSources().BootstrapJS, bundle, moduleJS, css),
		ContentDigest:  digest,
		ManifestSHA256: ManifestSHA256(rawManifest),
	}, nil
}

func RemoveStaleBundle(hostRoot *os.Root, name string, rawManifest []byte, contentDigest string) error {
	if err := ensureNoSymlinkInRoot(hostRoot, name); err != nil {
		return err
	}
	activeRoot, err := openVerifiedSubRoot(hostRoot, name)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	currentManifest, readErr := readVerifiedRegularFile(activeRoot, ManifestAssetName, hostUIMaxManifestBytes)
	if readErr != nil {
		activeRoot.Close()
		return readErr
	}
	if ManifestSHA256(currentManifest) != ManifestSHA256(rawManifest) {
		activeRoot.Close()
		return errors.New("活动包已被替换，拒绝清理")
	}
	files, readErr := readVerifiedHostUIRoot(activeRoot)
	if readErr != nil {
		activeRoot.Close()
		return readErr
	}
	if ContentDigest(files) != contentDigest {
		activeRoot.Close()
		return errors.New("活动包内容已变化，拒绝清理")
	}
	if err := activeRoot.Close(); err != nil {
		return err
	}
	retired := fmt.Sprintf("stale-%d", time.Now().UTC().UnixNano())
	if err := hostRoot.Rename(name, retired); err != nil {
		return err
	}
	// Never move a partially removed stale tree back into the active path.
	return hostRoot.RemoveAll(retired)
}

func InjectBundleHashFor(dataDir, coreVersion string) string {
	assets, err := ResolveAssets(dataDir, coreVersion, DefaultKeys())
	if err == nil {
		return assets.BundleHash
	}
	emb := getEmbeddedSources()
	return ComputeInjectBundleHash(emb.BootstrapJS, BuildRendererBundle(emb.ProviderJS, emb.RendererJS), "", "")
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
		data, readErr := readVerifiedRegularFile(filesRoot, rel, webassets.MaxHostUIFileBytes)
		if readErr != nil {
			return nil, fmt.Errorf("无法读取必需文件 %s：%w", rel, readErr)
		}
		total += int64(len(data))
		if total > webassets.MaxHostUIExtractedBytes {
			return nil, errors.New("host-ui 资源总大小超出限制")
		}
		files[rel] = data
	}
	return files, nil
}

func verifySignedHostUIManifest(raw []byte, keys map[string]ed25519.PublicKey) (Entry, error) {
	if len(raw) == 0 || len(raw) > hostUIMaxManifestBytes {
		return Entry{}, errors.New("签名清单为空或超过大小限制")
	}
	if len(keys) == 0 {
		return Entry{}, errors.New("未配置官方签名公钥")
	}
	return webassets.VerifyHostUIEntry(raw, keys)
}

func CoreCompatible(coreVersion, minCoreVersion string) bool {
	min := strings.TrimSpace(minCoreVersion)
	cur := strings.TrimSpace(coreVersion)
	if min == "" || cur == "" {
		return false
	}
	cmp, ok := CompareSemver(cur, min)
	return ok && cmp >= 0
}

func CompareSemver(left, right string) (int, bool) {
	return webassets.CompareCoreSemver(left, right)
}

type hostUIRollbackReattachKey struct{}

func withHostUIRollbackReattach(ctx context.Context) context.Context {
	return context.WithValue(ctx, hostUIRollbackReattachKey{}, true)
}

func IsRollbackReattach(ctx context.Context) bool {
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

func IsApplyReattach(ctx context.Context) bool {
	if ctx == nil {
		return false
	}
	v, _ := ctx.Value(hostUIApplyReattachKey{}).(bool)
	return v
}

// These two are vars so tests can shorten them and prove the child eval timeout
// fires before the parent attach context's deadline.
var (
	HotUpdateEvalTimeout       = 20 * time.Second
	hostUIFallbackRetryTimeout = 15 * time.Second
)

func EvalContext(parent context.Context, isHotUpdate bool) (context.Context, context.CancelFunc) {
	if !isHotUpdate || IsApplyReattach(parent) {
		return parent, func() {}
	}
	return context.WithTimeout(parent, HotUpdateEvalTimeout)
}

func FallbackContext(parent context.Context) (context.Context, context.CancelFunc) {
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

// Manager handles checking, downloading, verifying, activating, rolling
// back and resetting signed external host-ui bundles from the plugins-latest channel.
type Manager struct {
	dataDir           string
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
	latest      *Entry
	signedRaw   []byte
}

func (m *Manager) SetReattachError(err error) {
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

// pinDataDir registers the data directory's real path and file identity in the
// process-wide pin at construction time, so any later swap of the directory or
// an ancestor is rejected by every subsequent openPinnedHostUIDataRoot call.
func (m *Manager) pinDataDir() {
	if m.dataDir == "" {
		return
	}
	root, _, _, err := openPinnedHostUIDataRoot(m.dataDir)
	if err != nil {
		return
	}
	root.Close()
}

func NewManager(cfg Options) *Manager {
	m := &Manager{
		dataDir:           strings.TrimSpace(cfg.DataDir),
		coreVersion:       strings.TrimPrefix(strings.TrimSpace(cfg.CoreVersion), "v"),
		releaseTag:        strings.TrimSpace(cfg.ReleaseTag),
		allowInsecureHTTP: cfg.AllowInsecureHTTP,
		onApplyReattach:   cfg.OnApplyReattach,
		onApplied:         cfg.OnApplied,
	}
	m.pinDataDir()
	if m.releaseTag == "" {
		m.releaseTag = hostUIDefaultReleaseTag
	}
	if len(cfg.OfficialKeys) > 0 {
		m.keys = make(map[string]ed25519.PublicKey, len(cfg.OfficialKeys))
		for id, key := range cfg.OfficialKeys {
			m.keys[id] = append(ed25519.PublicKey(nil), key...)
		}
	} else {
		m.keys = DefaultKeys()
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

func (m *Manager) validURL(u *url.URL) bool {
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

func (m *Manager) assetURL(base, asset string) (string, error) {
	raw := strings.TrimRight(base, "/") + "/download/" + url.PathEscape(m.releaseTag) + "/" + url.PathEscape(asset)
	u, err := url.Parse(raw)
	if err != nil || !m.validURL(u) {
		return "", errors.New("host-ui 更新源地址无效")
	}
	return u.String(), nil
}

func (m *Manager) resolveCurrentAssets() (Assets, error) {
	if m.dataDir == "" {
		return ResolveEmbeddedAssets("")
	}
	return resolveHostUIAssets(m.dataDir, m.coreVersion, m.keys)
}

func (m *Manager) Status() Status {
	resolved, err := m.resolveCurrentAssets()
	status := Status{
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
		status.CoreCompatible = CoreCompatible(m.coreVersion, m.latest.MinCoreVersion)
		status.ArchiveBytes = m.latest.ArchiveBytes
		status.PublishedAt = m.latest.PublishedAt
		status.ReleaseNotes = m.latest.ReleaseNotes
		if status.CoreCompatible && CompareVersionNewer(m.latest.Version, webassets.EmbeddedHostUIVersion) &&
			(resolved.Source == "embedded" || CompareVersionNewer(m.latest.Version, resolved.Version)) {
			status.UpdateAvailable = true
		}
	}
	return status
}

func CompareVersionNewer(candidate, current string) bool {
	cmp, ok := CompareSemver(candidate, current)
	return ok && cmp > 0
}

func (m *Manager) Check(ctx context.Context) (Status, error) {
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

func (m *Manager) fetchManifestWithFallback(ctx context.Context) (Entry, []byte, string, error) {
	var entry Entry
	body, source, err := m.fetchAssetWithFallback(ctx, ManifestAssetName, "manifest", hostUICheckTimeout, hostUIMaxManifestBytes, func(body []byte) error {
		var verifyErr error
		entry, verifyErr = verifySignedHostUIManifest(body, m.keys)
		return verifyErr
	})
	return entry, body, source, err
}

func (m *Manager) fetchAssetWithFallback(ctx context.Context, asset, kind string, timeout time.Duration, maxBytes int64, validate func([]byte) error) ([]byte, string, error) {
	var firstErr error
	for _, base := range m.sources {
		reqURL, err := m.assetURL(base, asset)
		if err != nil {
			if firstErr == nil {
				firstErr = err
			}
			continue
		}
		perCtx, cancel := context.WithTimeout(ctx, timeout)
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
		body, readErr := io.ReadAll(io.LimitReader(resp.Body, maxBytes+1))
		resp.Body.Close()
		cancel()
		if resp.StatusCode != http.StatusOK {
			if firstErr == nil {
				if kind == "manifest" {
					firstErr = fmt.Errorf("host-ui 清单服务返回 HTTP %d", resp.StatusCode)
				} else {
					firstErr = fmt.Errorf("下载 host-ui 压缩包返回 HTTP %d", resp.StatusCode)
				}
			}
			continue
		}
		if readErr != nil || int64(len(body)) > maxBytes {
			if firstErr == nil {
				if kind == "manifest" {
					firstErr = errors.New("无法读取 host-ui 清单或文件过大")
				} else {
					firstErr = errors.New("host-ui 压缩包大小与签名清单不匹配")
				}
			}
			continue
		}
		if validate != nil {
			if validateErr := validate(body); validateErr != nil {
				if firstErr == nil {
					firstErr = validateErr
				}
				continue
			}
		}
		return body, base, nil
	}
	if firstErr == nil {
		firstErr = errors.New("未配置有效的 host-ui 更新源")
	}
	return nil, "", firstErr
}

func (m *Manager) withHostUIDirLock(fn func() error) error {
	dataRoot, realDir, _, rootErr := openPinnedHostUIDataRoot(m.dataDir)
	if rootErr != nil {
		return rootErr
	}
	defer dataRoot.Close()
	lock := DirMutex(realDir)
	lock.Lock()
	defer lock.Unlock()
	return fn()
}

// resolveHostUIAssetsLocked resolves without taking the per-directory mutex;
// callers must already hold it. The data dir is re-pinned through the
// process-wide pin map, which rejects any path or identity change since the
// first open.
func (m *Manager) resolveHostUIAssetsLocked() (Assets, error) {
	dataRoot, _, _, err := openPinnedHostUIDataRoot(m.dataDir)
	if err != nil {
		if os.IsNotExist(err) {
			return ResolveEmbeddedAssets("")
		}
		return ResolveEmbeddedAssets(err.Error() + "，已回退内嵌版本")
	}
	defer dataRoot.Close()
	return resolveHostUIAssetsFromRoot(dataRoot, m.coreVersion, m.keys)
}

// Apply downloads, verifies, atomically activates the latest signed host-ui
// bundle (rolling back cleanly on any failure), and triggers re-attach so the
// host reloads via bootstrap.js's idempotent replacement path.
func (m *Manager) Apply(ctx context.Context) (Status, error) {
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
	if !CoreCompatible(m.coreVersion, entry.MinCoreVersion) {
		return m.Status(), fmt.Errorf("该 host-ui 资源包需要核心版本 >= %s", entry.MinCoreVersion)
	}
	if !CompareVersionNewer(entry.Version, webassets.EmbeddedHostUIVersion) {
		return m.Status(), fmt.Errorf("该 host-ui 资源包版本必须高于内嵌版本 %s", webassets.EmbeddedHostUIVersion)
	}
	archiveBytes, err := m.downloadArchiveWithFallback(ctx, entry)
	if err != nil {
		return m.Status(), err
	}
	files, err := ExtractVerifiedZip(archiveBytes, entry.ContentDigest)
	if err != nil {
		return m.Status(), err
	}
	expectedManifestSHA := ManifestSHA256(signedRaw)
	var hadActive bool
	var prevResolved Assets
	if err := m.withHostUIDirLock(func() error {
		prevResolved, _ = m.resolveHostUIAssetsLocked()
		var commitErr error
		hadActive, commitErr = m.commitActiveBundle(signedRaw, files, &prevResolved)
		if commitErr != nil {
			return commitErr
		}
		resolved, resErr := m.resolveHostUIAssetsLocked()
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
		previousAttach := readAttachState(m.dataDir)["at"]
		// Detach from the caller HTTP request context: when hostui.apply is
		// invoked through the existing host bridge, bootstrap.js closes old bridge
		// connections while swapping in the new bridge, which cancels the caller's
		// HTTP context mid-reattach. Release the directory mutex before calling
		// reattach so QuarantineFailedBundle cannot deadlock on the same lock.
		reattachCtx, reattachCancel := context.WithTimeout(withHostUIApplyReattach(context.WithoutCancel(ctx)), 45*time.Second)
		reattachErr = m.onApplyReattach(reattachCtx)
		reattachCancel()
		state := readAttachState(m.dataDir)
		stamp, _ := state["at"].(string)
		bound = stamp != "" && stamp != previousAttach && state["status"] == "installed" &&
			state["corePid"] == float64(readCorePID(m.dataDir))
	}
	// All reattach outcomes share one locked inspection of disk state so a valid
	// replacement bundle (even one sharing identical asset bytes under a different
	// signed version/manifest) is never overwritten by rollback or misreported as
	// this Apply succeeding.
	var finalErr error
	var needRollbackReattach bool
	lockErr := m.withHostUIDirLock(func() error {
		diskResolved, diskErr := m.resolveHostUIAssetsLocked()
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
	// withHostUIDirLock returns early — without running the closure — when the
	// data dir can no longer be opened (removed/renamed/ancestor swap during the
	// reattach window). A failed reattach must never be reported as success and
	// ReattachError must not be cleared; file rollback is impossible without the
	// directory, so no rollback or rollback reattach is forced here.
	if lockErr != nil && finalErr == nil {
		if reattachErr != nil {
			finalErr = errors.Join(reattachErr, fmt.Errorf("重接后无法打开 host-ui 数据目录，跳过回滚检查：%w", lockErr))
		} else {
			finalErr = fmt.Errorf("重接后无法打开 host-ui 数据目录，无法确认安装结果：%w", lockErr)
		}
	}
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
func (m *Manager) Reset(ctx context.Context) (Status, error) {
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

func (m *Manager) downloadArchiveWithFallback(ctx context.Context, entry Entry) ([]byte, error) {
	body, _, err := m.fetchAssetWithFallback(ctx, entry.Archive, "archive", hostUIDownloadTimeout, webassets.MaxHostUIArchiveBytes, func(body []byte) error {
		if int64(len(body)) != entry.ArchiveBytes {
			return errors.New("host-ui 压缩包大小与签名清单不匹配")
		}
		if webassets.SHA256(body) != entry.ArchiveSHA256 {
			return errors.New("host-ui 压缩包 SHA-256 校验失败")
		}
		return nil
	})
	return body, err
}

func ExtractVerifiedZip(archive []byte, expectedDigest string) (map[string][]byte, error) {
	return webassets.ExtractHostUIArchive(archive, hostUIRequiredFiles, expectedDigest)
}

func (m *Manager) openSafeHostUIRootLocked(create bool) (*os.Root, error) {
	dataRoot, _, _, err := openPinnedHostUIDataRoot(m.dataDir)
	if err != nil {
		return nil, fmt.Errorf("拒绝操作 host-ui：%w", err)
	}
	defer dataRoot.Close()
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

func readVerifiedRegularFile(root *os.Root, name string, maxBytes int64) ([]byte, error) {
	st, err := root.Lstat(name)
	if err != nil {
		return nil, err
	}
	if !st.Mode().IsRegular() || st.Size() <= 0 || st.Size() > maxBytes {
		return nil, fmt.Errorf("文件无效或超过大小限制：%s", name)
	}
	file, err := root.Open(name)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	opened, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if !opened.Mode().IsRegular() || !os.SameFile(st, opened) {
		return nil, fmt.Errorf("文件在打开前被替换：%s", name)
	}
	data, err := io.ReadAll(io.LimitReader(file, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) != st.Size() {
		return nil, fmt.Errorf("文件读取期间大小变化：%s", name)
	}
	return data, nil
}

// SetOnApplyReattach replaces the reattach callback on this manager.
func (m *Manager) SetOnApplyReattach(fn func(ctx context.Context) error) {
	m.onApplyReattach = fn
}

// WithDirLock runs fn while holding the per-directory Host UI mutex.
func (m *Manager) WithDirLock(fn func() error) error {
	return m.withHostUIDirLock(fn)
}

// RollbackAndVerifyLocked rolls back active to previous (or embedded) and
// re-verifies the resulting bundle; callers must hold WithDirLock.
func (m *Manager) RollbackAndVerifyLocked(hadActive bool, prevResolved Assets) error {
	return m.rollbackAndVerifyLocked(hadActive, prevResolved)
}

// CommitActiveBundle atomically stages and activates a verified bundle directory.
func (m *Manager) CommitActiveBundle(signedRaw []byte, files map[string][]byte, prevResolved *Assets) (bool, error) {
	return m.commitActiveBundle(signedRaw, files, prevResolved)
}

func (m *Manager) commitActiveBundle(signedRaw []byte, files map[string][]byte, prevResolved *Assets) (bool, error) {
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
	if err := stagingRoot.WriteFile(ManifestAssetName, signedRaw, 0o600); err != nil {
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

func (m *Manager) verifyPreviousBackupLocked(hostRoot *os.Root, prevResolved Assets) error {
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
	st, err := prevRoot.Lstat(ManifestAssetName)
	if err != nil || !st.Mode().IsRegular() {
		return errors.New("回滚备份目录 previous 缺少有效签名清单")
	}
	rawManifest, err := readVerifiedRegularFile(prevRoot, ManifestAssetName, hostUIMaxManifestBytes)
	if err != nil {
		return fmt.Errorf("读取回滚备份签名清单失败：%w", err)
	}
	keys := m.keys
	if len(keys) == 0 {
		keys = DefaultKeys()
	}
	entry, err := verifySignedHostUIManifest(rawManifest, keys)
	if err != nil {
		return fmt.Errorf("回滚备份签名校验失败：%w", err)
	}
	if !CoreCompatible(m.coreVersion, entry.MinCoreVersion) {
		return fmt.Errorf("回滚备份与当前核心版本 %s 不兼容", m.coreVersion)
	}
	if !CompareVersionNewer(entry.Version, webassets.EmbeddedHostUIVersion) {
		return errors.New("回滚备份版本不高于内嵌 Host UI，拒绝恢复")
	}
	files, err := readVerifiedHostUIRoot(prevRoot)
	if err != nil {
		return fmt.Errorf("回滚备份资源文件不完整：%w", err)
	}
	digest := ContentDigest(files)
	if digest != entry.ContentDigest ||
		(prevResolved.ContentDigest != "" && digest != prevResolved.ContentDigest) ||
		(prevResolved.Version != "" && entry.Version != prevResolved.Version) ||
		(prevResolved.ManifestSHA256 != "" && ManifestSHA256(rawManifest) != prevResolved.ManifestSHA256) {
		return errors.New("回滚备份内容或版本身份不匹配，拒绝替换当前目录")
	}
	return nil
}

func (m *Manager) rollbackAndVerifyLocked(hadActive bool, prevResolved Assets) error {
	if err := m.rollbackActiveBundle(hadActive, prevResolved); err != nil {
		return err
	}
	after, afterErr := m.resolveHostUIAssetsLocked()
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

func (m *Manager) rollbackActiveBundle(hadActive bool, prevResolved Assets) error {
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

func (m *Manager) cleanupPreviousBundle() {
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

package plugins

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"enhancedkimi/internal/httpx"
	"enhancedkimi/internal/platform"
	"enhancedkimi/internal/redact"
	"enhancedkimi/internal/storage"
)

const (
	defaultUpdateRepo        = "wssz527/kimicode-plus"
	defaultGitHubReleaseBase = "https://github.com"
	defaultCNBMirrorBase     = "https://cnb.cool"
	pluginCheckPerSourceWait = 8 * time.Second
	pluginDownloadWait       = 60 * time.Second

	UpdateStateIdle     = "idle"
	UpdateStateChecking = "checking"
	UpdateStateReady    = "ready"
	UpdateStateError    = "error"
)

var updateRepoPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9-]*/[a-zA-Z0-9_.-]+$`)

// UpdateOptions configures the official standalone plugin update channel.
// Sources follow the same "CNB mirror first, GitHub fallback" ordering as the
// core updater, using a dedicated non-latest release tag (`plugins-latest`).
type UpdateOptions struct {
	CoreVersion          string
	Repo                 string
	ReleaseBaseURL       string
	MirrorReleaseBaseURL string
	ReleaseTag           string
	AllowInsecureHTTP    bool
	HTTPClient           *http.Client
	OfficialKeys         map[string]ed25519.PublicKey
	AutoCheckDelay       time.Duration
	AutoCheckInterval    time.Duration
}

// WithUpdater attaches online official plugin update settings to the manager.
func WithUpdater(cfg UpdateOptions) Option {
	return func(o *Options) { o.Updater = cfg }
}

// WithOfficialKeys sets the trusted Ed25519 public keys used to verify signed
// official plugin catalogs and persisted official attestations.
func WithOfficialKeys(keys map[string]ed25519.PublicKey) Option {
	return func(o *Options) { o.OfficialKeys = keys }
}

// UpdateItem describes the update availability of one installed official plugin,
// or the first-install availability of one official plugin from the catalog that
// is not installed yet.
type UpdateItem struct {
	PluginID           string   `json:"pluginId"`
	Name               string   `json:"name,omitempty"`
	CurrentVersion     string   `json:"currentVersion"`
	LatestVersion      string   `json:"latestVersion"`
	UpdateAvailable    bool     `json:"updateAvailable"`
	CanApply           bool     `json:"canApply"`
	CannotApplyReason  string   `json:"cannotApplyReason,omitempty"`
	NeedsConsent       bool     `json:"needsConsent"`
	AddedCapabilities  []string `json:"addedCapabilities,omitempty"`
	AddedPrivileged    []string `json:"addedPrivileged,omitempty"`
	ArchiveBytes       int64    `json:"archiveBytes,omitempty"`
	PublishedAt        string   `json:"publishedAt,omitempty"`
	ReleaseNotes       string   `json:"releaseNotes,omitempty"`
	MinCoreVersion     string   `json:"minCoreVersion,omitempty"`
	RequiresCoreUpdate bool     `json:"requiresCoreUpdate"`
	HostCompatible     bool     `json:"hostCompatible"`
	// Installed is false for catalog entries that are not installed (including
	// uninstalled tombstones); those items offer a first online install instead
	// of an update.
	Installed        bool     `json:"installed"`
	InstallAvailable bool     `json:"installAvailable"`
	Description      string   `json:"description,omitempty"`
	Category         string   `json:"category,omitempty"`
	EntryHint        string   `json:"entryHint,omitempty"`
	DefaultInstalled bool     `json:"defaultInstalled,omitempty"`
	Capabilities     []string `json:"capabilities,omitempty"`
	APIVersion       int      `json:"apiVersion,omitempty"`
}

// UpdateStatus is the snapshot returned by GET /plugins/updates and POST /plugins/updates/check.
type UpdateStatus struct {
	State          string                `json:"state"`
	CheckedAt      string                `json:"checkedAt,omitempty"`
	Source         string                `json:"source,omitempty"`
	Error          string                `json:"error,omitempty"`
	AvailableCount int                   `json:"availableCount"`
	Items          map[string]UpdateItem `json:"items"`
}

// UpdateRequest carries optional confirmation flags when applying a plugin update.
type UpdateRequest struct {
	ExpectedVersion     string `json:"expectedVersion,omitempty"`
	InstalledOnly       bool   `json:"installedOnly,omitempty"`
	ConfirmCapabilities bool   `json:"confirmCapabilities,omitempty"`
	ConfirmPrivileged   bool   `json:"confirmPrivileged,omitempty"`
}

type pluginUpdater struct {
	coreVersion       string
	releaseTag        string
	sources           []string
	allowInsecureHTTP bool
	client            http.Client
	configErr         error
	autoCheckDelay    time.Duration
	autoCheckInterval time.Duration

	opMu          sync.Mutex
	mu            sync.RWMutex
	state         string
	checkedAt     time.Time
	activeSource  string
	lastErr       string
	catalog       *OfficialPluginCatalog
	signedRaw     []byte
	autoCheckOnce sync.Once
	stopCtx       context.Context
	stopCancel    context.CancelFunc
}

func newPluginUpdater(cfg UpdateOptions) *pluginUpdater {
	ctx, cancel := context.WithCancel(context.Background())
	u := &pluginUpdater{
		coreVersion:       strings.TrimPrefix(strings.TrimSpace(cfg.CoreVersion), "v"),
		releaseTag:        strings.TrimSpace(cfg.ReleaseTag),
		allowInsecureHTTP: cfg.AllowInsecureHTTP,
		state:             UpdateStateIdle,
		autoCheckDelay:    cfg.AutoCheckDelay,
		autoCheckInterval: cfg.AutoCheckInterval,
		stopCtx:           ctx,
		stopCancel:        cancel,
	}
	if u.releaseTag == "" {
		u.releaseTag = DefaultPluginReleaseTag
	}
	if cfg.HTTPClient != nil {
		u.client = *cfg.HTTPClient
	}
	prevRedirect := u.client.CheckRedirect
	u.client.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) >= 10 || !u.validURL(req.URL) {
			return errors.New("插件更新服务重定向地址无效")
		}
		if prevRedirect != nil {
			return prevRedirect(req, via)
		}
		return nil
	}

	repo := strings.TrimSpace(cfg.Repo)
	if repo == "" {
		repo = strings.TrimSpace(os.Getenv("EKD_UPDATE_REPO"))
	}
	if repo == "" {
		repo = defaultUpdateRepo
	}
	releaseBase := strings.TrimRight(strings.TrimSpace(cfg.ReleaseBaseURL), "/")
	if releaseBase == "" {
		releaseBase = defaultGitHubReleaseBase
	}
	mirrorBase := strings.TrimRight(strings.TrimSpace(cfg.MirrorReleaseBaseURL), "/")
	if mirrorBase == "" {
		envMirror := strings.TrimSpace(os.Getenv("EKD_UPDATE_MIRROR_BASE"))
		switch {
		case strings.EqualFold(envMirror, "off"), strings.EqualFold(envMirror, "none"), strings.EqualFold(envMirror, "disabled"):
			mirrorBase = ""
		case envMirror != "":
			mirrorBase = strings.TrimRight(envMirror, "/")
		case cfg.ReleaseBaseURL == "" && repo == defaultUpdateRepo:
			mirrorBase = defaultCNBMirrorBase
		}
	}

	releaseURL, releaseErr := url.Parse(releaseBase)
	var mirrorURL *url.URL
	var mirrorErr error
	if mirrorBase != "" {
		mirrorURL, mirrorErr = url.Parse(mirrorBase)
	}
	switch {
	case !updateRepoPattern.MatchString(repo) || strings.HasSuffix(repo, "/.") || strings.HasSuffix(repo, "/.."):
		u.configErr = errors.New("EKD_UPDATE_REPO 必须使用有效的 owner/repo 格式")
	case mirrorBase != "" && (mirrorErr != nil || !u.validURL(mirrorURL) || mirrorURL.RawQuery != "" || mirrorURL.ForceQuery):
		u.configErr = errors.New("插件更新镜像地址必须是有效的 HTTPS 地址")
	case releaseErr != nil || !u.validURL(releaseURL) || releaseURL.RawQuery != "" || releaseURL.ForceQuery:
		u.configErr = errors.New("插件更新 Release 地址必须是有效的 HTTPS 地址")
	}
	if u.configErr == nil {
		if mirrorBase != "" {
			u.sources = append(u.sources, mirrorBase+"/"+repo+"/-/releases")
		}
		u.sources = append(u.sources, releaseBase+"/"+repo+"/releases")
	}
	return u
}

func (u *pluginUpdater) close() {
	if u == nil {
		return
	}
	u.stopCancel()
}

func (u *pluginUpdater) validURL(parsed *url.URL) bool {
	if parsed == nil || parsed.Hostname() == "" || parsed.User != nil || parsed.Fragment != "" || parsed.Opaque != "" {
		return false
	}
	return parsed.Scheme == "https" || (u.allowInsecureHTTP && parsed.Scheme == "http" &&
		(parsed.Hostname() == "localhost" || net.ParseIP(parsed.Hostname()).IsLoopback()))
}

func (u *pluginUpdater) assetURL(base, filename string) string {
	return base + "/download/" + url.PathEscape(u.releaseTag) + "/" + url.PathEscape(filename)
}

func (u *pluginUpdater) get(ctx context.Context, address, accept string) (*http.Response, error) {
	parsed, err := url.Parse(address)
	if err != nil || !u.validURL(parsed) {
		return nil, errors.New("插件更新地址无效")
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, parsed.String(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", accept)
	req.Header.Set("Cache-Control", "no-cache")
	req.Header.Set("Pragma", "no-cache")
	ua := "KimiCodePlus"
	if u.coreVersion != "" {
		ua += "/" + u.coreVersion
	}
	req.Header.Set("User-Agent", ua)
	return u.client.Do(req)
}

func (u *pluginUpdater) orderedDownloadSources() []string {
	u.mu.RLock()
	active := u.activeSource
	u.mu.RUnlock()
	out := make([]string, 0, len(u.sources))
	if active != "" {
		out = append(out, active)
	}
	for _, base := range u.sources {
		if base == active {
			continue
		}
		out = append(out, base)
	}
	return out
}

// StartAutoUpdateCheck periodically runs silent plugin update checks while the
// manager stays open. Failures never overwrite an already valid check snapshot.
func (m *Manager) StartAutoUpdateCheck() {
	if m.updater == nil || len(m.officialKeys) == 0 {
		return
	}
	m.updater.autoCheckOnce.Do(func() {
		delay := m.updater.autoCheckDelay
		if delay <= 0 {
			delay = 25 * time.Second
		}
		interval := m.updater.autoCheckInterval
		if interval <= 0 {
			interval = 4 * time.Hour
		}
		go func() {
			timer := time.NewTimer(delay)
			defer timer.Stop()
			for {
				select {
				case <-m.updater.stopCtx.Done():
					return
				case <-timer.C:
					_, _ = m.checkUpdatesInternal(m.updater.stopCtx, true)
					timer.Reset(interval)
				}
			}
		}()
	})
}

// UpdateStatus returns the cached plugin update check evaluated against the
// currently installed plugin versions, grants, host version and safe mode.
// Before any online check has succeeded (or when the check failed), the offline
// official catalog entries fill the items map as first-install offers, so the
// page can present every official plugin on demand even with no network.
func (m *Manager) UpdateStatus() UpdateStatus {
	if m.updater == nil {
		return UpdateStatus{State: UpdateStateIdle, Items: map[string]UpdateItem{}}
	}
	m.updater.mu.RLock()
	state := m.updater.state
	checkedAt := m.updater.checkedAt
	source := m.updater.activeSource
	lastErr := m.updater.lastErr
	var catalog *OfficialPluginCatalog
	if m.updater.catalog != nil {
		cp := *m.updater.catalog
		cp.Plugins = append([]OfficialPluginEntry(nil), m.updater.catalog.Plugins...)
		cp.ExtendedPlugins = append([]OfficialPluginEntry(nil), m.updater.catalog.ExtendedPlugins...)
		catalog = &cp
	}
	m.updater.mu.RUnlock()

	out := UpdateStatus{
		State:  state,
		Source: source,
		Error:  lastErr,
		Items:  map[string]UpdateItem{},
	}
	if !checkedAt.IsZero() {
		out.CheckedAt = checkedAt.UTC().Format(time.RFC3339)
	}

	m.mu.Lock()
	host := m.host
	installed := make([]entry, 0, len(m.order))
	for _, id := range m.order {
		if item := m.entries[id]; item != nil {
			installed = append(installed, *item)
		}
	}
	m.mu.Unlock()
	safe := m.safe()
	offlineCatalog := m.OfficialCatalogEntries()

	installedIDs := make(map[string]bool, len(installed))
	for _, item := range installed {
		installedIDs[item.manifest.ID] = true
		if catalog == nil || item.source != SourceBundled {
			continue
		}
		remote, ok := catalog.Find(item.manifest.ID)
		if !ok {
			continue
		}
		evaluated := m.evaluateUpdate(item, remote, host, safe)
		evaluated.Installed = true
		out.Items[item.manifest.ID] = evaluated
		if evaluated.UpdateAvailable {
			out.AvailableCount++
		}
	}
	if catalog != nil {
		// Official plugins that are not installed (including uninstalled
		// tombstones) show up as first-install offers so the page can surface the
		// full catalog.
		for _, remote := range catalog.AllPlugins() {
			if installedIDs[remote.ID] {
				continue
			}
			item := m.evaluateFirstInstall(remote, host, safe)
			out.Items[remote.ID] = item
			if item.InstallAvailable {
				out.AvailableCount++
			}
		}
	}
	// Offline guidance: with no verified online catalog yet, the compiled
	// official catalog offers first installs too. The entries carry no archive
	// metadata, so applying one still requires a signed-catalog check first.
	if catalog == nil || len(catalog.AllPlugins()) == 0 {
		for _, entry := range offlineCatalog {
			if installedIDs[entry.ID] {
				continue
			}
			if _, exists := out.Items[entry.ID]; exists {
				continue
			}
			item := m.evaluateOfflineEntry(entry, host, safe)
			out.Items[entry.ID] = item
		}
	}
	for _, entry := range offlineCatalog {
		if item, ok := out.Items[entry.ID]; ok {
			item.Category = entry.Category
			item.EntryHint = entry.EntryHint
			item.DefaultInstalled = entry.DefaultInstalled
			out.Items[entry.ID] = item
		}
	}
	return out
}

// evaluateOfflineEntry builds the offline guidance offer for one compiled
// catalog entry. The item is always InstallAvailable=false with the guidance
// reason: there is no signed archive to download until the online check lands.
func (m *Manager) evaluateOfflineEntry(entry OfficialCatalogEntry, host string, safe bool) UpdateItem {
	hostOK := host == "" || hostVersionListSupports(entry.HostVersions, host)
	added, addedPriv := diffCapabilities(nil, entry.Capabilities)
	res := UpdateItem{
		PluginID:          entry.ID,
		Name:              entry.Name,
		CurrentVersion:    "",
		LatestVersion:     entry.Version,
		UpdateAvailable:   false,
		NeedsConsent:      len(added) > 0,
		AddedCapabilities: added,
		AddedPrivileged:   addedPriv,
		MinCoreVersion:    entry.MinCoreVersion,
		HostCompatible:    hostOK,
		Installed:         false,
		InstallAvailable:  false,
		Description:       entry.Description,
		Capabilities:      append([]string(nil), entry.Capabilities...),
		APIVersion:        entry.APIVersion,
		CannotApplyReason: "官方插件按需安装需要先联网检查签名目录；请点击检查更新后一键安装",
	}
	_ = safe
	return res
}

// evaluateFirstInstall builds the catalog offer for one not-installed official
// plugin. An empty manifest stands in for the missing install; the grant diff is
// therefore the full declared capability list.
func (m *Manager) evaluateFirstInstall(remote OfficialPluginEntry, host string, safe bool) UpdateItem {
	hostOK := host == "" || hostVersionListSupports(remote.HostVersions, host)
	added, addedPriv := diffCapabilities(nil, remote.Capabilities)
	notes := strings.ToValidUTF8(remote.ReleaseNotes[:min(len(remote.ReleaseNotes), 8<<10)], "")
	res := UpdateItem{
		PluginID:          remote.ID,
		Name:              remote.Name,
		CurrentVersion:    "",
		LatestVersion:     remote.Version,
		UpdateAvailable:   false,
		NeedsConsent:      len(added) > 0,
		AddedCapabilities: added,
		AddedPrivileged:   addedPriv,
		ArchiveBytes:      remote.ArchiveBytes,
		PublishedAt:       remote.PublishedAt,
		ReleaseNotes:      notes,
		MinCoreVersion:    remote.MinCoreVersion,
		HostCompatible:    hostOK,
		Installed:         false,
		InstallAvailable:  false,
		Description:       remote.Description,
		Capabilities:      append([]string(nil), remote.Capabilities...),
		APIVersion:        remote.APIVersion,
	}
	switch {
	case safe:
		res.CannotApplyReason = "安全模式下无法安装插件，请先关闭安全模式"
	case m.pluginsDir() == "":
		res.CannotApplyReason = "没有可用的数据目录，无法安装插件"
	case !hostOK:
		res.CannotApplyReason = fmt.Sprintf("该插件版本未声明支持当前 KimiCode+ 宿主版本（%s），无法在线安装", host)
	case remote.APIVersion > APIVersion:
		res.RequiresCoreUpdate = true
		res.CannotApplyReason = "该插件需要更新版本的插件接口，请先更新 KimiCode+ 核心"
	case remote.MinCoreVersion != "" && m.updater != nil && m.updater.coreVersion != "":
		if cmp, ok := compareCoreSemver(m.updater.coreVersion, remote.MinCoreVersion); ok && cmp < 0 {
			res.RequiresCoreUpdate = true
			res.CannotApplyReason = fmt.Sprintf("该插件版本需要 KimiCode+ v%s 或更高版本，请先更新核心", strings.TrimPrefix(remote.MinCoreVersion, "v"))
		}
	}
	if res.CannotApplyReason == "" {
		res.InstallAvailable = true
		res.CanApply = true
	}
	return res
}

func (m *Manager) evaluateUpdate(item entry, remote OfficialPluginEntry, host string, safe bool) UpdateItem {
	available := newerVersion(remote.Version, item.manifest.Version)
	hostOK := host == "" || hostVersionListSupports(remote.HostVersions, host)
	added, addedPriv := diffCapabilities(item.grants.Names(), remote.Capabilities)
	notes := strings.ToValidUTF8(remote.ReleaseNotes[:min(len(remote.ReleaseNotes), 8<<10)], "")
	res := UpdateItem{
		PluginID:          item.manifest.ID,
		Name:              remote.Name,
		CurrentVersion:    item.manifest.Version,
		LatestVersion:     remote.Version,
		UpdateAvailable:   available,
		NeedsConsent:      len(added) > 0,
		AddedCapabilities: added,
		AddedPrivileged:   addedPriv,
		ArchiveBytes:      remote.ArchiveBytes,
		PublishedAt:       remote.PublishedAt,
		ReleaseNotes:      notes,
		MinCoreVersion:    remote.MinCoreVersion,
		HostCompatible:    hostOK,
	}
	if !available {
		return res
	}
	switch {
	case safe:
		res.CannotApplyReason = "安全模式下无法更新插件，请先关闭安全模式"
	case m.pluginsDir() == "":
		res.CannotApplyReason = "没有可用的数据目录，无法更新插件"
	case !hostOK:
		res.CannotApplyReason = fmt.Sprintf("该插件版本未声明支持当前 KimiCode+ 宿主版本（%s），无法在线更新", host)
	case remote.APIVersion > APIVersion:
		res.RequiresCoreUpdate = true
		res.CannotApplyReason = "该插件需要更新版本的插件接口，请先更新 KimiCode+ 核心"
	case remote.MinCoreVersion != "" && m.updater != nil && m.updater.coreVersion != "":
		if cmp, ok := compareCoreSemver(m.updater.coreVersion, remote.MinCoreVersion); ok && cmp < 0 {
			res.RequiresCoreUpdate = true
			res.CannotApplyReason = fmt.Sprintf("该插件版本需要 KimiCode+ v%s 或更高版本，请先更新核心", strings.TrimPrefix(remote.MinCoreVersion, "v"))
		}
	}
	res.CanApply = res.CannotApplyReason == ""
	return res
}

func hostVersionListSupports(patterns []string, host string) bool {
	return Manifest{HostVersions: patterns}.HostVersionSupported(host)
}

func (m *Manager) verifyUnpackedManifestCompatibility(manifest Manifest, host string) error {
	if !hostCompatible(manifest, host) {
		return apiError(http.StatusBadGateway, "PLUGIN_PACKAGE_MISMATCH",
			fmt.Sprintf("插件包未声明支持当前 KimiCode+ 宿主版本（%s），已拒绝安装", strings.TrimSpace(host)))
	}
	minCore := strings.TrimSpace(manifest.MinCoreVersion)
	if minCore == "" || m.updater == nil {
		return nil
	}
	core := strings.TrimSpace(m.updater.coreVersion)
	if core == "" {
		return nil
	}
	cmp, ok := compareCoreSemver(core, minCore)
	if !ok || cmp < 0 {
		return apiError(http.StatusBadGateway, "PLUGIN_PACKAGE_MISMATCH",
			fmt.Sprintf("插件包要求 KimiCode+ v%s 或更高版本，已拒绝安装", strings.TrimPrefix(minCore, "v")))
	}
	return nil
}

func diffCapabilities(currentGranted, nextDeclared []string) (added []string, addedPrivileged []string) {
	have := make(map[string]bool, len(currentGranted))
	for _, capName := range currentGranted {
		have[capName] = true
	}
	for _, raw := range nextDeclared {
		parsed, err := ParseCapabilities([]string{raw})
		if err != nil {
			continue
		}
		for _, norm := range parsed.Names() {
			if have[norm] {
				continue
			}
			have[norm] = true
			added = append(added, norm)
			if RequiresPrivilege(norm) {
				addedPrivileged = append(addedPrivileged, norm)
			}
		}
	}
	sort.Strings(added)
	sort.Strings(addedPrivileged)
	return added, addedPrivileged
}

// CheckUpdates fetches and verifies the signed official plugin catalog using
// the configured release sources (CNB mirror first, GitHub fallback).
func (m *Manager) CheckUpdates(ctx context.Context) (UpdateStatus, error) {
	return m.checkUpdatesInternal(ctx, false)
}

func (m *Manager) checkUpdatesInternal(ctx context.Context, silent bool) (UpdateStatus, error) {
	if m.updater == nil {
		return m.UpdateStatus(), apiError(http.StatusServiceUnavailable, "PLUGIN_UPDATE_UNCONFIGURED", "当前构建未启用插件在线更新")
	}
	if m.updater.configErr != nil {
		return m.UpdateStatus(), apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_CONFIG_INVALID", m.updater.configErr.Error())
	}
	if len(m.officialKeys) == 0 {
		return m.UpdateStatus(), apiError(http.StatusServiceUnavailable, "PLUGIN_UPDATE_KEY_MISSING", "未配置官方插件签名公钥")
	}
	if !m.updater.opMu.TryLock() {
		return m.UpdateStatus(), apiError(http.StatusConflict, "PLUGIN_UPDATE_BUSY", "正在检查或应用插件更新，请稍候")
	}
	defer m.updater.opMu.Unlock()

	m.updater.mu.RLock()
	prevState := m.updater.state
	prevCheckedAt := m.updater.checkedAt
	prevSource := m.updater.activeSource
	prevCatalog := m.updater.catalog
	prevRaw := m.updater.signedRaw
	m.updater.mu.RUnlock()

	if !silent {
		m.updater.mu.Lock()
		m.updater.state = UpdateStateChecking
		m.updater.lastErr = ""
		m.updater.mu.Unlock()
	}

	overallTimeout := 15 * time.Second
	if len(m.updater.sources) > 1 {
		overallTimeout = 20 * time.Second
	}
	checkCtx, cancel := context.WithTimeout(ctx, overallTimeout)
	defer cancel()
	stop := context.AfterFunc(m.updater.stopCtx, cancel)
	defer stop()

	catalog, raw, source, notPublished, fetchErr := m.fetchCatalogWithFallback(checkCtx)
	now := m.now()

	if fetchErr != nil {
		if silent && (prevState == UpdateStateReady || prevState == UpdateStateIdle) {
			m.updater.mu.Lock()
			m.updater.state = prevState
			m.updater.checkedAt = prevCheckedAt
			m.updater.activeSource = prevSource
			m.updater.catalog = prevCatalog
			m.updater.signedRaw = prevRaw
			m.updater.mu.Unlock()
			return m.UpdateStatus(), fetchErr
		}
		m.updater.mu.Lock()
		m.updater.state = UpdateStateError
		m.updater.checkedAt = now
		m.updater.lastErr = fetchErr.Error()
		m.updater.mu.Unlock()
		return m.UpdateStatus(), apiError(http.StatusBadGateway, "PLUGIN_UPDATE_CHECK_FAILED", fetchErr.Error())
	}

	if notPublished {
		empty := OfficialPluginCatalog{}
		m.updater.mu.Lock()
		m.updater.state = UpdateStateReady
		m.updater.checkedAt = now
		m.updater.activeSource = source
		m.updater.lastErr = ""
		m.updater.catalog = &empty
		m.updater.signedRaw = nil
		m.updater.mu.Unlock()
		return m.UpdateStatus(), nil
	}

	m.updater.mu.Lock()
	m.updater.state = UpdateStateReady
	m.updater.checkedAt = now
	m.updater.activeSource = source
	m.updater.lastErr = ""
	m.updater.catalog = &catalog
	m.updater.signedRaw = raw
	m.updater.mu.Unlock()
	m.backfillOfficialManifests(ctx, &catalog, raw)
	m.notifyUpdateCheck()
	return m.UpdateStatus(), nil
}

// backfillOfficialManifests persists the verified signed catalog into installs
// that predate the manifest channel (a v0.2.14 upgrade) so those official
// plugins regain durable signature evidence. The backfill only fires when the
// recorded version matches the catalog entry and the directory still matches
// the signed content digest; anything else keeps its current state.
func (m *Manager) backfillOfficialManifests(ctx context.Context, catalog *OfficialPluginCatalog, signedRaw []byte) {
	if len(signedRaw) == 0 || m.pluginsDir() == "" {
		return
	}
	m.mu.Lock()
	targets := make([]entry, 0, 4)
	for _, item := range m.entries {
		if item == nil || item.source != SourceBundled || len(item.officialManifest) > 0 {
			continue
		}
		entryMeta, ok := catalog.Find(item.manifest.ID)
		if !ok || entryMeta.Version != item.manifest.Version {
			continue
		}
		targets = append(targets, *item)
	}
	m.mu.Unlock()
	for _, item := range targets {
		digest, err := DirDigest(item.dir)
		if err != nil {
			continue
		}
		entryMeta, _ := catalog.Find(item.manifest.ID)
		if digest != entryMeta.ContentDigest {
			continue
		}
		updated, err := updateOfficialManifestIfUnchanged(ctx, m.db, item.manifest.ID, item.manifest.Version, item.source, signedRaw)
		if err != nil || !updated {
			continue
		}
		m.mu.Lock()
		if cur := m.entries[item.manifest.ID]; cur != nil &&
			cur.revision == item.revision &&
			cur.manifest.Version == item.manifest.Version &&
			cur.source == SourceBundled &&
			len(cur.officialManifest) == 0 {
			cur.officialManifest = append([]byte(nil), signedRaw...)
		}
		m.mu.Unlock()
	}
}

func (m *Manager) fetchCatalogWithFallback(ctx context.Context) (OfficialPluginCatalog, []byte, string, bool, error) {
	var (
		sawNotFound bool
		firstErr    error
		lastErr     error
	)
	for _, base := range m.updater.sources {
		attemptCtx := ctx
		cancel := func() {}
		if len(m.updater.sources) > 1 {
			attemptCtx, cancel = context.WithTimeout(ctx, pluginCheckPerSourceWait)
		}
		catalog, raw, notFound, err := m.fetchCatalogFrom(attemptCtx, base)
		cancel()
		if err == nil && !notFound {
			return catalog, raw, base, false, nil
		}
		if err == nil && notFound {
			sawNotFound = true
			continue
		}
		if firstErr == nil {
			firstErr = err
		}
		lastErr = err
		if ctx.Err() != nil {
			break
		}
	}
	if sawNotFound && firstErr == nil {
		source := ""
		if len(m.updater.sources) > 0 {
			source = m.updater.sources[0]
		}
		return OfficialPluginCatalog{}, nil, source, true, nil
	}
	if sawNotFound && lastErr != nil {
		return OfficialPluginCatalog{}, nil, "", false, lastErr
	}
	return OfficialPluginCatalog{}, nil, "", false, firstErr
}

func (m *Manager) fetchCatalogFrom(ctx context.Context, base string) (OfficialPluginCatalog, []byte, bool, error) {
	address := m.updater.assetURL(base, PluginManifestAssetName)
	res, err := m.updater.get(ctx, address, "application/json")
	if err != nil {
		return OfficialPluginCatalog{}, nil, false, fmt.Errorf("无法连接插件更新服务：%w", err)
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case http.StatusNotFound:
		return OfficialPluginCatalog{}, nil, true, nil
	case http.StatusOK:
	default:
		return OfficialPluginCatalog{}, nil, false, fmt.Errorf("插件更新服务返回 HTTP %d，请稍后重试", res.StatusCode)
	}
	body, err := readBoundedBytes(res.Body, maxPluginManifestBytes)
	if err != nil {
		return OfficialPluginCatalog{}, nil, false, errors.New("无法读取插件更新清单或文件过大")
	}
	catalog, err := VerifySignedPluginManifest(body, m.officialKeys)
	if err != nil {
		return OfficialPluginCatalog{}, nil, false, err
	}
	return catalog, body, false, nil
}

// ApplyUpdate downloads, verifies, and atomically installs a signed official
// plugin update. Running plugins are disabled, swapped, and re-enabled so the
// renderer hot-reloads the new module without restarting Kimi Code.
func (m *Manager) ApplyUpdate(ctx context.Context, id string, req UpdateRequest) (Plugin, error) {
	if m.safe() {
		return Plugin{}, apiError(http.StatusConflict, "SAFE_MODE", "安全模式下无法更新插件")
	}
	if m.updater == nil {
		return Plugin{}, apiError(http.StatusServiceUnavailable, "PLUGIN_UPDATE_UNCONFIGURED", "当前构建未启用插件在线更新")
	}
	if m.updater.configErr != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_CONFIG_INVALID", m.updater.configErr.Error())
	}
	if len(m.officialKeys) == 0 {
		return Plugin{}, apiError(http.StatusServiceUnavailable, "PLUGIN_UPDATE_KEY_MISSING", "未配置官方插件签名公钥")
	}
	if m.pluginsDir() == "" {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_STORAGE_UNAVAILABLE", "没有可用的数据目录，无法更新插件")
	}

	m.mu.Lock()
	live, ok := m.entries[id]
	var snapshot entry
	host := m.host
	if ok && live != nil {
		snapshot = *live
	}
	closed := m.closed
	m.mu.Unlock()
	if closed {
		return Plugin{}, m.closedError()
	}
	if req.InstalledOnly && !ok {
		return Plugin{}, apiError(http.StatusNotFound, "PLUGIN_NOT_INSTALLED", "插件已卸载，无法应用更新")
	}
	if ok && snapshot.pendingUpdate != nil {
		// Refuse before any compatibility evaluation or download: a pending
		// activation still owns the rollback backup, and overwriting it would
		// turn a recoverable failure into a lost previous version.
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UPDATE_PENDING_ACTIVATION", "上一轮官方更新尚未完成启动确认，暂不能叠加新的更新")
	}
	if ok && snapshot.source != SourceBundled {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_LOCAL_UPDATE_UNSUPPORTED", "本地安装的插件不支持官方在线更新，请重新从本地安装或恢复预装版本")
	}

	m.updater.mu.RLock()
	hasCatalog := m.updater.catalog != nil && len(m.updater.signedRaw) > 0
	m.updater.mu.RUnlock()
	if !hasCatalog {
		if _, err := m.CheckUpdates(ctx); err != nil {
			return Plugin{}, err
		}
	}

	if !m.updater.opMu.TryLock() {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UPDATE_BUSY", "正在检查或应用插件更新，请稍候")
	}
	defer m.updater.opMu.Unlock()

	m.updater.mu.RLock()
	catalog := m.updater.catalog
	signedRaw := append([]byte(nil), m.updater.signedRaw...)
	m.updater.mu.RUnlock()
	if catalog == nil || len(signedRaw) == 0 {
		return Plugin{}, apiError(http.StatusNotFound, "PLUGIN_UPDATE_UNAVAILABLE", "当前没有可用的官方插件更新")
	}
	remote, found := catalog.Find(id)
	if !found {
		return Plugin{}, apiError(http.StatusNotFound, "PLUGIN_UPDATE_UNAVAILABLE", "官方更新通道中未找到该插件")
	}
	if req.ExpectedVersion != "" && strings.TrimSpace(req.ExpectedVersion) != remote.Version {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UPDATE_VERSION_CHANGED", "可用插件版本已变化，请重新检查更新")
	}
	var eval UpdateItem
	var previous []string
	if ok {
		eval = m.evaluateUpdate(snapshot, remote, host, m.safe())
		if !eval.UpdateAvailable {
			return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UP_TO_DATE", "插件已是最新版本")
		}
		if !eval.CanApply {
			return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UPDATE_BLOCKED", eval.CannotApplyReason)
		}
		previous = snapshot.grants.Names()
	} else {
		eval = m.evaluateFirstInstall(remote, host, m.safe())
		if !eval.InstallAvailable {
			return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UPDATE_BLOCKED", eval.CannotApplyReason)
		}
	}
	if err := checkUpdateConsent(eval.AddedCapabilities, eval.AddedPrivileged, req); err != nil {
		return Plugin{}, err
	}

	if err := os.MkdirAll(m.pluginsDir(), 0o700); err != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_STORAGE_UNAVAILABLE", "无法创建插件目录")
	}
	stageDir, err := os.MkdirTemp(m.pluginsDir(), ".update-stage-*")
	if err != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法创建插件更新临时目录")
	}
	defer func() { _ = removePluginDir(stageDir) }()

	zipPath := filepath.Join(stageDir, "package.zip")
	if err := m.downloadPluginArchiveWithFallback(ctx, remote, zipPath); err != nil {
		return Plugin{}, err
	}

	pluginStage := filepath.Join(stageDir, "plugin")
	if err := os.MkdirAll(pluginStage, 0o700); err != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法准备插件解压目录")
	}
	if err := extractZip(zipPath, pluginStage); err != nil {
		return Plugin{}, apiError(http.StatusBadGateway, "PLUGIN_PACKAGE_INVALID", "插件更新包解压校验失败："+redact.Text(err.Error()))
	}
	manifestBytes, err := os.ReadFile(filepath.Join(pluginStage, "plugin.json"))
	if err != nil {
		return Plugin{}, apiError(http.StatusBadGateway, "PLUGIN_MANIFEST_INVALID", "插件更新包缺少 plugin.json")
	}
	manifest, err := ParseManifest(manifestBytes)
	if err != nil {
		return Plugin{}, apiError(http.StatusBadGateway, "PLUGIN_MANIFEST_INVALID", "插件更新包清单无效："+redact.Text(err.Error()))
	}
	if manifest.ID != id || manifest.Version != remote.Version || manifest.APIVersion != remote.APIVersion {
		return Plugin{}, apiError(http.StatusBadGateway, "PLUGIN_PACKAGE_MISMATCH", "插件更新包元数据与签名清单不一致")
	}
	if err := manifest.ValidateFiles(pluginStage); err != nil {
		return Plugin{}, apiError(http.StatusBadGateway, "PLUGIN_FILES_INVALID", "插件更新包文件校验失败："+redact.Text(err.Error()))
	}
	digest, err := DirDigest(pluginStage)
	if err != nil || digest != remote.ContentDigest {
		return Plugin{}, apiError(http.StatusBadGateway, "PLUGIN_DIGEST_MISMATCH", "插件更新包内容摘要与官方签名不一致，已拒绝安装")
	}
	if err := m.verifyUnpackedManifestCompatibility(manifest, host); err != nil {
		return Plugin{}, err
	}

	// Re-verify capability diff against the actual unpacked manifest.
	actualAdded, actualAddedPriv := diffCapabilities(previous, manifest.Capabilities)
	if err := checkUpdateConsent(actualAdded, actualAddedPriv, req); err != nil {
		return Plugin{}, err
	}

	pkg := stagedPackage{
		dir:      stageDir,
		manifest: manifest,
		data:     manifestBytes,
		digest:   digest,
	}
	if ok {
		return m.commitOfficialUpdate(ctx, pkg, signedRaw, req.ConfirmCapabilities)
	}
	grants, err := ParseCapabilities(manifest.Capabilities)
	if err != nil {
		return Plugin{}, apiError(http.StatusBadGateway, "PLUGIN_MANIFEST_INVALID", "插件安装包能力声明无效："+redact.Text(err.Error()))
	}
	return m.commitOfficialInstall(ctx, pkg, grants, signedRaw)
}

func checkUpdateConsent(added, addedPriv []string, req UpdateRequest) error {
	if len(added) > 0 && !req.ConfirmCapabilities {
		return apiError(http.StatusConflict, "PLUGIN_UPDATE_CONSENT_REQUIRED", "新版本申请了额外权限，需要确认后再更新")
	}
	if len(addedPriv) > 0 && !req.ConfirmPrivileged {
		return apiError(http.StatusConflict, "PLUGIN_PRIVILEGED_CONFIRM_REQUIRED", "新版本申请了高权限能力，需要明确确认风险后再更新")
	}
	return nil
}

// commitOfficialInstall moves a verified staged package into place as a fresh
// bundled-source install and records the signed manifest as durable evidence.
// It runs under installMu, like every other install commit.
func (m *Manager) commitOfficialInstall(ctx context.Context, pkg stagedPackage, grants Grants, signedManifest []byte) (Plugin, error) {
	m.installMu.Lock()
	defer m.installMu.Unlock()
	if m.safe() {
		return Plugin{}, apiError(http.StatusConflict, "SAFE_MODE", "安全模式已阻止安装或更新插件")
	}

	manifest := pkg.manifest
	id := manifest.ID
	target := filepath.Join(m.pluginsDir(), manifest.DataDirName())

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return Plugin{}, m.closedError()
	}
	if item := m.entries[id]; item != nil {
		if item.uninstallFailed {
			m.mu.Unlock()
			return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UNINSTALL_FAILED", "插件正在等待重试卸载，无法在线安装")
		}
		// An install that raced our download owns this ID, even if disabled.
		m.mu.Unlock()
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_INSTALL_FAILED", "插件安装状态已变化，请刷新后重试")
	}
	m.mu.Unlock()

	if err := os.MkdirAll(m.pluginsDir(), 0o700); err != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法创建插件目录")
	}
	if _, err := os.Lstat(target); err == nil {
		if prevTx, txErr := readUpdateTx(target); txErr == nil && prevTx != nil && prevTx.Phase == "installing" && prevTx.PluginID == id {
			if err := removePluginDir(target); err != nil {
				return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法清理中断的插件安装目录，请重试："+redact.Text(err.Error()))
			}
			if err := removeUpdateTx(target); err != nil {
				return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法清理中断的插件安装事务，请重试："+redact.Text(err.Error()))
			}
		} else {
			return Plugin{}, apiError(http.StatusConflict, "PLUGIN_ALREADY_INSTALLED", "插件目录已存在，请改用恢复预装插件或更新流程")
		}
	} else if !os.IsNotExist(err) {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法检查现有插件目录")
	}
	if err := m.prepareFreshInstall(ctx, id, SourceBundled, target); err != nil {
		return Plugin{}, err
	}
	if _, err := os.Lstat(target + ".previous"); err == nil {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_INSTALL_RECOVERY_PENDING", "检测到上次安装保留的旧版本备份，请重启完成恢复后再安装")
	} else if !os.IsNotExist(err) {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法检查现有插件备份目录")
	}
	installTx := updateTransaction{
		PluginID:   id,
		Phase:      "installing",
		NewVersion: manifest.Version,
		NewDigest:  pkg.digest,
		UpdatedAt:  storage.SortableTime(m.now()),
	}
	if err := writeUpdateTx(target, installTx); err != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法写入插件安装事务记录")
	}

	if err := renamePluginDir(pkg.pluginDir(), target); err != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法写入新版本插件文件")
	}
	digest, err := DirDigest(target)
	if err != nil || digest != pkg.digest {
		if removeErr := removePluginDir(target); removeErr != nil {
			return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "安装后的插件摘要校验失败，且无法清理新版本文件，已保留安装事务以便重启重试："+redact.Text(removeErr.Error()))
		}
		_ = removeUpdateTx(target)
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "安装后的插件摘要校验失败，已清理")
	}

	now := m.now()
	nextItem := &entry{
		manifest:         manifest,
		grants:           grants,
		declared:         manifest.CapabilityNames(),
		source:           SourceBundled,
		dir:              target,
		installDigest:    digest,
		officialManifest: append([]byte(nil), signedManifest...),
		state:            StateDisabled,
		enabled:          false,
		installed:        now,
		updated:          now,
	}
	stored := record{
		id:               manifest.ID,
		name:             manifest.Name,
		version:          manifest.Version,
		manifest:         pkg.data,
		capabilities:     grants.Names(),
		source:           SourceBundled,
		installDigest:    digest,
		officialManifest: nextItem.officialManifest,
		desired:          false,
		state:            StateDisabled,
		installedAt:      now,
		updatedAt:        now,
	}
	if err := saveRecord(ctx, m.db, stored); err != nil {
		if removeErr := removePluginDir(target); removeErr != nil {
			return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_STATE_UNAVAILABLE", "无法保存插件安装状态，且无法清理新版本文件，已保留安装事务以便重启重试："+redact.Text(removeErr.Error()))
		}
		_ = removeUpdateTx(target)
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_STATE_UNAVAILABLE", "无法保存插件安装状态")
	}
	if err := removeUpdateTx(target); err != nil {
		_ = recordActivity(ctx, m.db, id, ActivityError, "插件已安装，但安装事务记录未能清理："+redact.Text(err.Error()), now)
	}

	m.mu.Lock()
	// An uninstalled tombstone never carries an in-memory entry here, so adding
	// the entry back is all the clearing the tombstone needs on the DB side
	// (saveRecord replaced the tombstone row above).
	nextItem.revision = m.nextRevisionLocked()
	m.entries[id] = nextItem
	if !contains(m.order, id) {
		m.order = append(m.order, id)
		sortStrings(m.order)
	}
	snapshot := *nextItem
	host := m.host
	m.mu.Unlock()
	_ = recordActivity(ctx, m.db, id, ActivityInstall, "已从官方目录安装 "+manifest.Name+" "+manifest.Version, now)
	m.notifyChange()
	return m.present(snapshot, host), nil
}

func (m *Manager) downloadPluginArchiveWithFallback(ctx context.Context, remote OfficialPluginEntry, destPath string) error {
	sources := m.updater.orderedDownloadSources()
	var lastErr error
	for _, base := range sources {
		attemptCtx, cancel := context.WithTimeout(ctx, pluginDownloadWait)
		stop := context.AfterFunc(m.updater.stopCtx, cancel)
		err := m.downloadPluginArchiveFrom(attemptCtx, base, remote, destPath)
		stop()
		cancel()
		if err == nil {
			return nil
		}
		_ = removePluginFile(destPath)
		lastErr = err
		if ctx.Err() != nil {
			break
		}
	}
	if lastErr == nil {
		return apiError(http.StatusBadGateway, "PLUGIN_DOWNLOAD_FAILED", "没有可用的插件下载源")
	}
	return apiError(http.StatusBadGateway, "PLUGIN_DOWNLOAD_FAILED", lastErr.Error())
}

func (m *Manager) downloadPluginArchiveFrom(ctx context.Context, base string, remote OfficialPluginEntry, destPath string) error {
	address := m.updater.assetURL(base, remote.Archive)
	res, err := m.updater.get(ctx, address, "application/octet-stream")
	if err != nil {
		return fmt.Errorf("无法下载插件包：%w", err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("下载插件包失败，HTTP %d", res.StatusCode)
	}
	if res.ContentLength > zipLimit {
		return errors.New("插件包超过大小限制")
	}
	out, err := os.OpenFile(destPath, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	hash := sha256.New()
	written, copyErr := io.Copy(io.MultiWriter(out, hash), io.LimitReader(res.Body, zipLimit+1))
	closeErr := out.Close()
	if err := errors.Join(copyErr, closeErr); err != nil {
		return fmt.Errorf("保存插件包失败：%w", err)
	}
	if written > zipLimit {
		return errors.New("插件包超过大小限制")
	}
	if written != remote.ArchiveBytes {
		return errors.New("插件包大小与签名清单不一致")
	}
	if actual := hex.EncodeToString(hash.Sum(nil)); actual != remote.ArchiveSHA256 {
		return errors.New("插件包 SHA-256 校验失败，已丢弃")
	}
	return nil
}

func (m *Manager) commitOfficialUpdate(ctx context.Context, pkg stagedPackage, signedManifest []byte, grantAdded bool) (Plugin, error) {
	m.installMu.Lock()
	defer m.installMu.Unlock()
	if m.safe() {
		return Plugin{}, apiError(http.StatusConflict, "SAFE_MODE", "安全模式已阻止安装或更新插件")
	}

	manifest := pkg.manifest
	id := manifest.ID
	target := filepath.Join(m.pluginsDir(), manifest.DataDirName())

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return Plugin{}, m.closedError()
	}
	live := m.entries[id]
	if live == nil {
		m.mu.Unlock()
		return Plugin{}, apiError(http.StatusNotFound, "PLUGIN_NOT_FOUND", "插件未安装")
	}
	if live.source != SourceBundled {
		m.mu.Unlock()
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_LOCAL_UPDATE_UNSUPPORTED", "本地安装的插件不支持官方在线更新")
	}
	if live.uninstallFailed {
		m.mu.Unlock()
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UNINSTALL_FAILED", "插件正在等待重试卸载，无法在线更新")
	}
	if live.pendingUpdate != nil {
		m.mu.Unlock()
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UPDATE_PENDING_ACTIVATION", "上一轮官方更新尚未完成启动确认，暂不能覆盖现有回滚备份")
	}
	prevEntry := *live
	wasLive := live.state == StateEnabled
	wanted := live.enabled
	wasForced := live.forced
	m.mu.Unlock()

	if !newerVersion(manifest.Version, prevEntry.manifest.Version) {
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UP_TO_DATE", "插件已是最新版本")
	}

	grants, err := computeUpdatedGrants(prevEntry.grants, manifest, grantAdded)
	if err != nil {
		return Plugin{}, err
	}

	prevManifestBytes, _ := os.ReadFile(filepath.Join(target, "plugin.json"))
	prevDigest := m.trustedPluginDigest(prevEntry)
	if prevDigest != "" {
		prevEntry.installDigest = prevDigest
	}
	tx := updateTransaction{
		PluginID:         id,
		Phase:            "preparing",
		OldVersion:       prevEntry.manifest.Version,
		OldName:          prevEntry.manifest.Name,
		OldManifest:      prevManifestBytes,
		OldCapabilities:  prevEntry.grants.Names(),
		OldSource:        prevEntry.source,
		OldInstallDigest: prevDigest,
		OldOfficial:      append([]byte(nil), prevEntry.officialManifest...),
		OldDesired:       wanted,
		OldForced:        wasForced,
		OldInstalledAt:   storage.SortableTime(prevEntry.installed),
		NewVersion:       manifest.Version,
		NewDigest:        pkg.digest,
		UpdatedAt:        storage.SortableTime(m.now()),
	}

	if err := writeUpdateTx(target, tx); err != nil {
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法写入插件更新事务记录")
	}

	reEnablePrevious := func() {
		if !wanted {
			return
		}
		rbCtx, rbCancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
		defer rbCancel()
		_, _ = m.enable(rbCtx, id, wasForced)
	}

	if wasLive {
		if err := m.disableInternal(ctx, id, false); err != nil {
			_ = removeUpdateTx(target)
			return Plugin{}, err
		}
	}

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return Plugin{}, m.closedError()
	}
	if cur := m.entries[id]; cur != nil && cur.state == StateEnabled {
		m.mu.Unlock()
		_ = removeUpdateTx(target)
		return Plugin{}, apiError(http.StatusConflict, "PLUGIN_UPDATE_FAILED", "插件正在运行，无法替换文件")
	}

	tx.Phase = "swapped"
	if err := writeUpdateTx(target, tx); err != nil {
		m.mu.Unlock()
		reEnablePrevious()
		_ = removeUpdateTx(target)
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法写入插件更新事务记录")
	}

	backup := ""
	if _, err := os.Lstat(target); err == nil {
		backup = target + ".previous"
		if err := removePluginDir(backup); err != nil {
			m.mu.Unlock()
			reEnablePrevious()
			return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法清理旧插件备份")
		}
		if err := renamePluginDir(target, backup); err != nil {
			m.mu.Unlock()
			reEnablePrevious()
			_ = removeUpdateTx(target)
			return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法备份现有插件目录")
		}
	} else if !os.IsNotExist(err) {
		m.mu.Unlock()
		reEnablePrevious()
		_ = removeUpdateTx(target)
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", "无法检查现有插件目录")
	}

	restoreVerifiedPreCommit := func(reason string) (rollbackFailed bool, err error) {
		persistCorrupt := func(msg string) error {
			// The corrupted state must reach SQLite before anything else: only when
			// the record is durably faulted may the transaction marker and the
			// backup disappear, otherwise the next startup needs them to recover.
			rbCtx, rbCancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
			defer rbCancel()
			if stateErr := setState(rbCtx, m.db, id, StateCorrupt, false, msg, m.now()); stateErr != nil {
				_ = recordActivity(rbCtx, m.db, id, ActivityError, "插件更新失败且损坏状态未能落库，已保留更新事务与备份以便重启恢复："+redact.Text(stateErr.Error()), m.now())
				return stateErr
			}
			_ = recordActivity(rbCtx, m.db, id, ActivityError, msg, m.now())
			_ = removeUpdateTx(target)
			return nil
		}
		if prevDigest == "" || backup == "" {
			msg := reason + "，且旧版本缺少可信摘要或备份，已拒绝恢复并标记损坏"
			if cur := m.entries[id]; cur != nil {
				cur.state = StateCorrupt
				cur.enabled = false
				cur.pendingUpdate = nil
				cur.errText = msg
				cur.updated = m.now()
			}
			delete(m.tokens, id)
			m.mu.Unlock()
			_ = persistCorrupt(msg)
			m.notifyChange()
			return true, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", msg)
		}
		if backupDigest, dErr := DirDigest(backup); dErr != nil || backupDigest != prevDigest {
			msg := reason + "，且旧版本备份摘要校验失败，已拒绝恢复并标记损坏"
			if cur := m.entries[id]; cur != nil {
				cur.state = StateCorrupt
				cur.enabled = false
				cur.pendingUpdate = nil
				cur.errText = msg
				cur.updated = m.now()
			}
			delete(m.tokens, id)
			m.mu.Unlock()
			_ = persistCorrupt(msg)
			m.notifyChange()
			return true, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", msg)
		}
		if restoreErr := replacePluginDirWithBackup(target, backup); restoreErr != nil {
			msg := reason + "，且无法恢复已校验的旧版本备份，已保留旧版本备份与更新事务以便重启重试：" + redact.Text(restoreErr.Error())
			rbTx := tx
			rbTx.Phase = "rolling_back"
			rbTx.UpdatedAt = storage.SortableTime(m.now())
			_ = writeUpdateTx(target, rbTx)
			now := m.now()
			if cur := m.entries[id]; cur != nil {
				pending := rbTx
				cur.state = StateFaulted
				cur.enabled = wanted
				cur.pendingUpdate = &pending
				cur.errText = msg
				cur.updated = now
			}
			delete(m.tokens, id)
			m.mu.Unlock()
			stCtx, stCancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
			if stateErr := setState(stCtx, m.db, id, StateFaulted, wanted, msg, now); stateErr != nil {
				_ = recordActivity(stCtx, m.db, id, ActivityError, "插件更新回滚失败且故障状态未能落库，已保留更新事务与旧版本备份："+redact.Text(stateErr.Error()), now)
			} else {
				_ = recordActivity(stCtx, m.db, id, ActivityError, msg, now)
			}
			stCancel()
			m.notifyChange()
			return true, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_ROLLBACK_FAILED", msg)
		}
		m.mu.Unlock()
		reEnablePrevious()
		_ = removeUpdateTx(target)
		return false, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", reason)
	}

	if err := renamePluginDir(pkg.pluginDir(), target); err != nil {
		_, rbErr := restoreVerifiedPreCommit("无法写入新版本插件文件")
		return Plugin{}, rbErr
	}

	digest, err := DirDigest(target)
	if err != nil || digest != pkg.digest {
		_, rbErr := restoreVerifiedPreCommit("安装后的插件摘要校验失败")
		return Plugin{}, rbErr
	}

	now := m.now()
	nextItem := &entry{
		manifest:         manifest,
		grants:           grants,
		declared:         manifest.CapabilityNames(),
		source:           SourceBundled,
		dir:              target,
		installDigest:    digest,
		officialManifest: append([]byte(nil), signedManifest...),
		revision:         m.nextRevisionLocked(),
		state:            StateDisabled,
		enabled:          wanted,
		forced:           wanted && !m.compatible(manifest),
		installed:        prevEntry.installed,
		updated:          now,
	}
	if nextItem.installed.IsZero() {
		nextItem.installed = now
	}
	stored := record{
		id:               manifest.ID,
		name:             manifest.Name,
		version:          manifest.Version,
		manifest:         pkg.data,
		capabilities:     grants.Names(),
		source:           SourceBundled,
		installDigest:    digest,
		officialManifest: nextItem.officialManifest,
		desired:          wanted,
		state:            StateDisabled,
		installedAt:      nextItem.installed,
		updatedAt:        now,
	}
	if err := saveRecord(ctx, m.db, stored); err != nil {
		rollbackFailed, rbErr := restoreVerifiedPreCommit("无法保存插件更新状态")
		if rollbackFailed {
			return Plugin{}, rbErr
		}
		return Plugin{}, apiError(http.StatusInternalServerError, "PLUGIN_STATE_UNAVAILABLE", "无法保存插件更新状态，已回滚原版本")
	}

	tx.Phase = "db_updated"
	tx.NewRevision = nextItem.revision
	_ = writeUpdateTx(target, tx)
	m.entries[id] = nextItem
	snapshot := *nextItem
	host := m.host
	m.mu.Unlock()

	// The backup and transaction marker stay on disk until the new version is
	// confirmed working (go enable succeeds, and when a renderer entry exists,
	// until the host renderer reports activation via report.ready).
	if wanted {
		reEnabled, enableErr := m.enable(ctx, id, wasForced)
		if enableErr != nil {
			_, restored, rbErr := m.rollbackOfficialUpdate(ctx, id, target, backup, prevEntry, prevManifestBytes, manifest, pkg.digest, enableErr)
			// Both branches surface rbErr; the distinction only matters because a
			// failed rollback must carry PLUGIN_UPDATE_ROLLBACK_FAILED, which rbErr
			// already does. Restored keeps the value explicit for readers.
			_ = restored
			return Plugin{}, rbErr
		}
		if manifest.Entry.HasActiveEntry() && backup != "" {
			tx.Phase = "pending_activation"
			tx.NewRevision = reEnabled.Revision
			txCopy := tx
			if txErr := writeUpdateTx(target, txCopy); txErr != nil {
				// The on-disk transaction marker is the only recovery evidence for
				// the activation phase; losing it would let a restart discard
				// `.previous` while the DB still holds the new version. Persist the
				// faulted state (keeping the desired intent) and release the new
				// version now, so startup recovery rolls back from `.previous`.
				now2 := m.now()
				msg := "无法持久化插件激活事务，已停止新版本并保留旧版本备份以便重启回滚：" + redact.Text(txErr.Error())
				m.mu.Lock()
				if cur := m.entries[id]; cur != nil && cur.revision == reEnabled.Revision {
					pending := txCopy
					cur.pendingUpdate = &pending
					cur.state = StateFaulted
					cur.enabled = false
					cur.errText = msg
					cur.updated = now2
				}
				delete(m.tokens, id)
				m.mu.Unlock()
				rbCtx, rbCancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
				_ = setState(rbCtx, m.db, id, StateFaulted, wanted, msg, now2)
				_ = recordActivity(rbCtx, m.db, id, ActivityError, msg, now2)
				m.releaseViews(id)
				m.releaseCommands(id)
				_ = m.releaseSessionWatches(rbCtx, id)
				_ = m.stopWorkWithReason(rbCtx, id, StopReasonUpdate)
				m.purgeStagedAndRecord(rbCtx, id, ActivityError, "插件已停止，但暂存附件未能清理：", now2)
				rbCancel()
				m.notifyChange()
				return m.present(*nextItem, host), apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_FAILED", msg)
			}
			m.mu.Lock()
			if cur := m.entries[id]; cur != nil && cur.revision == reEnabled.Revision {
				cur.pendingUpdate = &txCopy
			}
			m.mu.Unlock()
		} else {
			if cleanupErr := m.clearPendingUpdateFiles(id, target); cleanupErr != nil {
				_ = recordActivity(ctx, m.db, id, ActivityError, "插件已更新，但旧备份或事务记录未能清理："+redact.Text(cleanupErr.Error()), m.now())
			}
		}
		_ = recordActivity(ctx, m.db, id, ActivityUpgrade, fmt.Sprintf("已在线更新到 %s（原版本 %s）", manifest.Version, prevEntry.manifest.Version), m.now())
		return reEnabled, nil
	}
	if cleanupErr := m.clearPendingUpdateFiles(id, target); cleanupErr != nil {
		_ = recordActivity(ctx, m.db, id, ActivityError, "插件已更新，但旧备份或事务记录未能清理："+redact.Text(cleanupErr.Error()), m.now())
	}
	_ = recordActivity(ctx, m.db, id, ActivityUpgrade, fmt.Sprintf("已在线更新到 %s（原版本 %s）", manifest.Version, prevEntry.manifest.Version), m.now())
	m.notifyChange()
	return m.present(snapshot, host), nil
}

type updateTransaction struct {
	PluginID         string   `json:"pluginId"`
	Phase            string   `json:"phase"`
	OldVersion       string   `json:"oldVersion"`
	OldName          string   `json:"oldName"`
	OldManifest      []byte   `json:"oldManifest,omitempty"`
	OldCapabilities  []string `json:"oldCapabilities"`
	OldSource        string   `json:"oldSource"`
	OldInstallDigest string   `json:"oldInstallDigest"`
	OldOfficial      []byte   `json:"oldOfficialManifest,omitempty"`
	OldDesired       bool     `json:"oldDesired"`
	OldForced        bool     `json:"oldForced"`
	OldInstalledAt   string   `json:"oldInstalledAt,omitempty"`
	NewVersion       string   `json:"newVersion"`
	NewDigest        string   `json:"newDigest"`
	NewRevision      int64    `json:"newRevision"`
	UpdatedAt        string   `json:"updatedAt,omitempty"`
	// UserDisabled records an explicit stop decision made after the update
	// transaction was written. Startup recovery may restore OldDesired after an
	// internal pause during an update, but it must never undo this decision.
	UserDisabled bool `json:"userDisabled,omitempty"`
}

func (tx updateTransaction) recoveredDesired() bool {
	return tx.OldDesired && !tx.UserDisabled
}

func updateTxPath(target string) string {
	return target + ".update-tx.json"
}

var (
	pluginRenamePath = func(src, dst string) error {
		return platform.RetryFileOperation(func() error { return os.Rename(src, dst) })
	}
	pluginRemoveAllPath = func(path string) error {
		if path == "" {
			return nil
		}
		err := platform.RetryFileOperation(func() error { return os.RemoveAll(path) })
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	pluginRemoveFilePath = func(path string) error {
		if path == "" {
			return nil
		}
		err := platform.RetryFileOperation(func() error { return os.Remove(path) })
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
)

func removePluginDir(path string) error {
	return pluginRemoveAllPath(path)
}

func removePluginFile(path string) error {
	return pluginRemoveFilePath(path)
}

func replacePluginDirWithBackup(target, backup string) error {
	if err := removePluginDir(target); err != nil {
		return fmt.Errorf("remove replacement directory: %w", err)
	}
	if err := renamePluginDir(backup, target); err != nil {
		return fmt.Errorf("restore previous directory: %w", err)
	}
	return nil
}

func writeUpdateTx(target string, tx updateTransaction) error {
	if target == "" {
		return nil
	}
	raw, err := json.Marshal(tx)
	if err != nil {
		return err
	}
	dst := updateTxPath(target)
	tmp := dst + ".tmp"
	return platform.RetryFileOperation(func() error {
		if err := os.WriteFile(tmp, raw, 0o600); err != nil {
			return err
		}
		if err := os.Rename(tmp, dst); err != nil {
			_ = os.Remove(tmp)
			return err
		}
		return nil
	})
}

func readUpdateTx(target string) (*updateTransaction, error) {
	raw, err := os.ReadFile(updateTxPath(target))
	if err != nil {
		return nil, err
	}
	var tx updateTransaction
	if err := json.Unmarshal(raw, &tx); err != nil {
		return nil, err
	}
	return &tx, nil
}

func removeUpdateTx(target string) error {
	if target == "" {
		return nil
	}
	if err := removePluginFile(updateTxPath(target) + ".tmp"); err != nil {
		return err
	}
	return removePluginFile(updateTxPath(target))
}

// markPendingUpdateExplicitlyDisabled persists an explicit user stop intent in
// any residual update transaction. Without this, recovery would mistake the
// DB's desired=false written by Disable or Uninstall for the transient pause
// performed inside an update and restore OldDesired=true on the next launch.
func (m *Manager) markPendingUpdateExplicitlyDisabled(id, dir string) error {
	if dir == "" {
		return nil
	}
	tx, readErr := readUpdateTx(dir)
	if readErr != nil && !errors.Is(readErr, os.ErrNotExist) {
		m.mu.Lock()
		if cur := m.entries[id]; cur != nil && cur.pendingUpdate != nil {
			copy := *cur.pendingUpdate
			tx = &copy
		}
		m.mu.Unlock()
		if tx == nil {
			return readErr
		}
	}
	if tx == nil {
		m.mu.Lock()
		if cur := m.entries[id]; cur != nil && cur.pendingUpdate != nil {
			copy := *cur.pendingUpdate
			tx = &copy
		}
		m.mu.Unlock()
	}
	if tx == nil {
		return nil
	}
	tx.UserDisabled = true
	tx.UpdatedAt = storage.SortableTime(m.now())
	if err := writeUpdateTx(dir, *tx); err != nil {
		return err
	}
	m.mu.Lock()
	if cur := m.entries[id]; cur != nil && cur.pendingUpdate != nil {
		copy := *cur.pendingUpdate
		copy.UserDisabled = true
		cur.pendingUpdate = &copy
	}
	m.mu.Unlock()
	return nil
}

func (m *Manager) clearPendingUpdateFiles(id, dir string) error {
	if dir == "" {
		return nil
	}
	if err := removePluginDir(dir + ".previous"); err != nil {
		return fmt.Errorf("remove previous plugin backup: %w", err)
	}
	if err := removeUpdateTx(dir); err != nil {
		return fmt.Errorf("remove plugin update transaction: %w", err)
	}
	return nil
}

func (m *Manager) commitPendingOfficialUpdate(id, token string, rev int64, hasRev bool) (committed bool, stale bool, err error) {
	m.installMu.Lock()
	defer m.installMu.Unlock()
	m.mu.Lock()
	item := m.entries[id]
	if item == nil || !subtleEqual(m.tokens[id], token) || (hasRev && item.revision != rev) {
		m.mu.Unlock()
		return false, true, nil
	}
	if item.pendingUpdate == nil {
		m.mu.Unlock()
		return false, false, nil
	}
	if !hasRev || rev <= 0 || item.revision != rev || item.pendingUpdate.NewRevision != rev {
		m.mu.Unlock()
		return false, true, nil
	}
	dir := item.dir
	tx := *item.pendingUpdate
	tx.Phase = "committed"
	tx.UpdatedAt = storage.SortableTime(m.now())
	if err := writeUpdateTx(dir, tx); err != nil {
		m.mu.Unlock()
		return false, false, apiError(http.StatusServiceUnavailable, "PLUGIN_UPDATE_COMMIT_FAILED", "无法保存插件激活确认，请重试")
	}
	item.pendingUpdate = nil
	m.mu.Unlock()
	if err := m.clearPendingUpdateFiles(id, dir); err != nil {
		_ = recordActivity(context.Background(), m.db, id, ActivityError, "插件已确认激活，但旧备份或事务记录未能清理："+redact.Text(err.Error()), m.now())
	}
	return true, false, nil
}

func (m *Manager) tryRollbackPendingOfficialUpdateLocked(ctx context.Context, id, token string, rev int64, hasRev bool, detail string) (rolledBack bool, deferred bool, restoredVersion string, state string) {
	m.mu.Lock()
	item := m.entries[id]
	if item == nil || item.pendingUpdate == nil || !subtleEqual(m.tokens[id], token) {
		m.mu.Unlock()
		return false, false, "", ""
	}
	if hasRev && item.pendingUpdate.NewRevision != rev && item.revision != rev {
		m.mu.Unlock()
		return false, false, "", ""
	}
	tx := *item.pendingUpdate
	dir := item.dir
	newManifest := item.manifest
	item.pendingUpdate = nil
	m.mu.Unlock()

	rbCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
	defer cancel()

	// Persist rolling_back intent BEFORE disableInternal writes desired=false to
	// SQLite so a crash between disableInternal and rollbackOfficialUpdate cannot
	// cause startup recovery to treat the update as a committed disabled version
	// and delete `.previous`.
	rbIntent := tx
	rbIntent.Phase = "rolling_back"
	rbIntent.UpdatedAt = storage.SortableTime(m.now())
	if writeErr := writeUpdateTx(dir, rbIntent); writeErr != nil {
		now := m.now()
		msg := "无法持久化插件回滚意图，已停止故障版本并保留旧版本备份以便重启恢复：" + redact.Text(writeErr.Error())
		var keepDesired bool
		m.mu.Lock()
		if cur := m.entries[id]; cur != nil && (cur.revision == tx.NewRevision || cur.pendingUpdate == nil) {
			txCopy := tx
			cur.pendingUpdate = &txCopy
			cur.state = StateFaulted
			cur.errText = msg
			cur.updated = now
			keepDesired = cur.enabled
		}
		delete(m.tokens, id)
		m.mu.Unlock()
		// The faulted state must reach SQLite before any cleanup: the release calls
		// below run against the same 15s budget, and if they exhaust it the record
		// would still claim ENABLED after the process dies with `.previous` in
		// place — exactly the state startup recovery cannot reconcile.
		stCtx, stCancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		_ = setState(stCtx, m.db, id, StateFaulted, keepDesired, msg, now)
		_ = recordActivity(stCtx, m.db, id, ActivityError, msg, now)
		stCancel()
		m.releaseViews(id)
		m.releaseCommands(id)
		_ = m.releaseSessionWatches(rbCtx, id)
		_ = m.stopWorkWithReason(rbCtx, id, StopReasonUpdate)
		m.purgeStagedAndRecord(rbCtx, id, ActivityError, "插件已停止，但暂存附件未能清理：", now)
		// Crucially preserve desired=keepDesired (not false) while recording StateFaulted,
		// so startup recovery never deletes `.previous` and instead rolls back to it.
		m.notifyChange()
		return false, true, "", StateFaulted
	}

	// Stop the failing new version first so its token, views, commands and watches are revoked,
	// while keeping `.previous` intact for rollbackOfficialUpdate below.
	_ = m.disableInternal(rbCtx, id, false)

	backup := dir + ".previous"
	prevManifestBytes := tx.OldManifest
	if len(prevManifestBytes) == 0 {
		prevManifestBytes, _ = os.ReadFile(filepath.Join(backup, "plugin.json"))
	}
	prevManifest, parseErr := ParseManifest(prevManifestBytes)
	if parseErr != nil {
		prevManifest = Manifest{ID: id, Name: tx.OldName, Version: tx.OldVersion}
	}
	prevGrants, _ := ParseCapabilities(tx.OldCapabilities)
	installedAt, _ := storage.ParseSortableTime(tx.OldInstalledAt)
	prevEntry := entry{
		manifest:         prevManifest,
		grants:           prevGrants,
		declared:         prevManifest.CapabilityNames(),
		source:           tx.OldSource,
		dir:              dir,
		installDigest:    tx.OldInstallDigest,
		officialManifest: append([]byte(nil), tx.OldOfficial...),
		enabled:          tx.OldDesired,
		forced:           tx.OldForced,
		installed:        installedAt,
	}
	restoredState := prevEntry.manifest.Version
	_, restored, _ := m.rollbackOfficialUpdate(rbCtx, id, dir, backup, prevEntry, prevManifestBytes, newManifest, tx.NewDigest, errors.New(detail))
	if !restored {
		// The backup was refused or could not be restored: report the truth so the
		// renderer never renders "已回滚" for an install still sitting on the new
		// (now corrupt) version.
		state := ""
		plugin, _ := m.Get(id)
		if plugin.State != "" {
			state = plugin.State
		}
		return false, false, "", state
	}
	return true, false, restoredState, ""
}

// recoverUpdateTransactionOnLoad reconciles interrupted official updates on
// manager startup by cross-checking SQLite's recorded version/digest against
// the live directory digest and `.previous` backup digest rather than trusting
// tx.Phase alone (which can lag behind saveRecord across a crash).
func (m *Manager) recoverUpdateTransactionOnLoad(ctx context.Context, rec *record, dir string, manifest Manifest, grants Grants, state string, revision int64) (*updateTransaction, Manifest, Grants, string, string) {
	backup := dir + ".previous"
	_, mainErr := os.Stat(dir)
	mainOK := mainErr == nil
	_, backupErr := os.Stat(backup)
	backupOK := backupErr == nil

	tx, txErr := readUpdateTx(dir)
	if txErr == nil && tx != nil {
		mainDigest := ""
		if mainOK {
			if d, dErr := DirDigest(dir); dErr == nil {
				mainDigest = d
			}
		}
		backupDigest := ""
		if backupOK {
			if d, dErr := DirDigest(backup); dErr == nil {
				backupDigest = d
			}
		}

		restoreOldRecord := func(fallbackDigest string) (Manifest, Grants, string, error) {
			oldRaw := tx.OldManifest
			if len(oldRaw) == 0 {
				oldRaw, _ = os.ReadFile(filepath.Join(dir, "plugin.json"))
			}
			oldManifest, parseErr := ParseManifest(oldRaw)
			if parseErr != nil {
				return Manifest{}, Grants{}, StateCorrupt, parseErr
			}
			oldGrants, _ := ParseCapabilities(tx.OldCapabilities)
			oldInstalled, _ := storage.ParseSortableTime(tx.OldInstalledAt)
			if oldInstalled.IsZero() {
				oldInstalled = rec.installedAt
			}
			rec.name = oldManifest.Name
			rec.version = oldManifest.Version
			rec.manifest = oldRaw
			rec.capabilities = oldGrants.Names()
			if tx.OldSource != "" {
				rec.source = tx.OldSource
			}
			rec.installDigest = tx.OldInstallDigest
			if rec.installDigest == "" {
				rec.installDigest = fallbackDigest
			}
			rec.officialManifest = append([]byte(nil), tx.OldOfficial...)
			rec.desired = tx.recoveredDesired()
			rec.state = StateDisabled
			if rec.desired {
				rec.state = StateEnabled
			}
			rec.installedAt = oldInstalled
			rec.updatedAt = m.now()
			if saveErr := saveRecord(ctx, m.db, *rec); saveErr != nil {
				return oldManifest, oldGrants, StateFaulted, saveErr
			}
			return oldManifest, oldGrants, rec.state, nil
		}

		// Require both version and digest agreement when checking whether SQLite
		// holds the committed new record or the previous record.
		dbCommittedNew := false
		if tx.NewVersion != "" && tx.NewDigest != "" {
			dbCommittedNew = rec.version == tx.NewVersion && rec.installDigest == tx.NewDigest
		} else if tx.NewVersion != "" && tx.NewVersion != tx.OldVersion {
			dbCommittedNew = rec.version == tx.NewVersion
		} else if tx.NewDigest != "" {
			dbCommittedNew = rec.installDigest == tx.NewDigest
		} else {
			dbCommittedNew = tx.Phase == "db_updated" || tx.Phase == "pending_activation"
		}
		dbMatchesOld := (tx.OldVersion == "" || rec.version == tx.OldVersion) &&
			(tx.OldInstallDigest == "" || rec.installDigest == "" || rec.installDigest == tx.OldInstallDigest)
		if !dbCommittedNew && !dbMatchesOld {
			// The transaction describes neither the current DB record nor its
			// predecessor (for example an old transaction left beside a restored
			// or newly installed version). Preserve the live files and durable
			// user intent instead of rolling a newer installation back.
			if removeErr := removeUpdateTx(dir); removeErr != nil {
				msg := "启动忽略不属于当前安装的残留更新事务，但事务记录未能清理：" + redact.Text(removeErr.Error())
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return nil, manifest, grants, state, msg
			}
			return nil, manifest, grants, state, ""
		}

		oldExpected := tx.OldInstallDigest
		if oldExpected == "" && dbMatchesOld {
			oldExpected = rec.installDigest
		}
		if oldExpected == "" {
			oldManifestRaw := tx.OldManifest
			if len(oldManifestRaw) == 0 && dbMatchesOld {
				oldManifestRaw = rec.manifest
			}
			if oldM, pErr := ParseManifest(oldManifestRaw); pErr == nil {
				oldExpected = m.trustedPluginDigest(entry{
					manifest:         oldM,
					source:           tx.OldSource,
					officialManifest: tx.OldOfficial,
				})
			}
		}
		newExpected := tx.NewDigest
		if newExpected == "" && dbCommittedNew {
			newExpected = rec.installDigest
		}

		mainMatchesOld := mainOK && mainDigest != "" && oldExpected != "" && mainDigest == oldExpected
		backupMatchesOld := backupOK && backupDigest != "" && oldExpected != "" && backupDigest == oldExpected
		mainMatchesNew := mainOK && mainDigest != "" && newExpected != "" && mainDigest == newExpected
		if mainMatchesNew {
			liveRaw, readErr := os.ReadFile(filepath.Join(dir, "plugin.json"))
			live, parseErr := ParseManifest(liveRaw)
			mainMatchesNew = readErr == nil && parseErr == nil && live.ID == rec.id && live.Version == rec.version &&
				(tx.NewVersion == "" || live.Version == tx.NewVersion)
		}

		if tx.Phase == "rolling_back" {
			if mainMatchesOld {
				oldManifest, oldGrants, oldState, saveErr := restoreOldRecord(mainDigest)
				if saveErr != nil {
					msg := "启动恢复回滚状态失败：" + redact.Text(saveErr.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, StateFaulted, msg
				}
				if backupOK {
					if err := removePluginDir(backup); err != nil {
						msg := "启动已完成中断的插件回滚，但旧备份未能清理：" + redact.Text(err.Error())
						_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
						return tx, oldManifest, oldGrants, oldState, msg
					}
				}
				if err := removeUpdateTx(dir); err != nil {
					msg := "启动已完成中断的插件回滚，但事务记录未能清理：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, oldManifest, oldGrants, oldState, msg
				}
				msg := "启动已完成中断的插件回滚，恢复旧版本 " + oldManifest.Version
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return nil, oldManifest, oldGrants, oldState, msg
			}
			if backupMatchesOld {
				if err := replacePluginDirWithBackup(dir, backup); err != nil {
					msg := "启动恢复中断的插件回滚失败：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, StateFaulted, msg
				}
				oldManifest, oldGrants, oldState, saveErr := restoreOldRecord(backupDigest)
				if saveErr != nil {
					msg := "启动恢复回滚记录失败：" + redact.Text(saveErr.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, StateFaulted, msg
				}
				if err := removeUpdateTx(dir); err != nil {
					msg := "启动已恢复旧版本，但事务记录未能清理：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, oldManifest, oldGrants, oldState, msg
				}
				msg := "启动已完成中断的插件回滚，恢复旧版本 " + oldManifest.Version
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return nil, oldManifest, oldGrants, oldState, msg
			}
			_ = removeUpdateTx(dir)
			return nil, manifest, grants, StateCorrupt, "启动检测到中断的插件回滚且旧版本备份摘要校验失败"
		}

		if !dbCommittedNew {
			// Crash occurred before SQLite committed the new version (possibly after
			// disableInternal persisted desired=false). Restore files and old desired
			// intent only when digests match the recorded previous version.
			syncOldState := func(actualDigest string) (Manifest, Grants, string, error) {
				if !dbMatchesOld {
					return restoreOldRecord(actualDigest)
				}
				desired := tx.recoveredDesired()
				if rec.desired != desired {
					rec.desired = desired
					if state == StateDisabled || state == StateEnabled {
						if desired {
							state = StateEnabled
						} else {
							state = StateDisabled
						}
					}
					rec.state = state
					rec.updatedAt = m.now()
					if saveErr := saveRecord(ctx, m.db, *rec); saveErr != nil {
						return manifest, grants, StateFaulted, saveErr
					}
				}
				return manifest, grants, state, nil
			}
			if mainMatchesOld {
				nextManifest, nextGrants, nextState, saveErr := syncOldState(mainDigest)
				if saveErr != nil {
					msg := "启动恢复插件启用意图失败：" + redact.Text(saveErr.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, StateFaulted, msg
				}
				if backupOK {
					if err := removePluginDir(backup); err != nil {
						msg := "启动恢复原插件版本后旧备份未能清理：" + redact.Text(err.Error())
						_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
						return tx, nextManifest, nextGrants, nextState, msg
					}
				}
				if err := removeUpdateTx(dir); err != nil {
					msg := "启动恢复原插件版本后事务记录未能清理：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, nextManifest, nextGrants, nextState, msg
				}
				return nil, nextManifest, nextGrants, nextState, ""
			}
			if backupMatchesOld {
				if err := replacePluginDirWithBackup(dir, backup); err != nil {
					msg := "启动恢复中断的插件更新失败：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, StateFaulted, msg
				}
				nextManifest, nextGrants, nextState, saveErr := syncOldState(backupDigest)
				if saveErr != nil {
					msg := "启动恢复插件状态记录失败：" + redact.Text(saveErr.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, StateFaulted, msg
				}
				if err := removeUpdateTx(dir); err != nil {
					msg := "启动已恢复原插件版本，但事务记录未能清理：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, nextManifest, nextGrants, nextState, msg
				}
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, "已从中断的更新事务恢复原插件版本 "+rec.version, m.now())
				return nil, nextManifest, nextGrants, nextState, ""
			}
			_ = removeUpdateTx(dir)
			return nil, manifest, grants, StateCorrupt, "启动检测到中断的插件更新且无法验证旧版本备份"
		}

		// SQLite already committed the new version (whether tx.Phase reached
		// `db_updated`/`pending_activation` or crashed right after saveRecord
		// while still marked `swapped`).
		if mainMatchesNew {
			// If the pending activation already faulted (e.g. rollback intent write
			// failed during runtime, or the activation transaction itself failed to
			// persist), roll back to the verified `.previous` copy now instead of
			// discarding `.previous`. Phase matching is deliberately wider than
			// `pending_activation`: a crash can leave the marker at db_updated,
			// swapped or even rolling_back while the faulted state is already
			// recorded, and every one of those means the new version never
			// confirmed.
			if backupMatchesOld && rec.state == StateFaulted &&
				(tx.Phase == "pending_activation" || tx.Phase == "db_updated" || tx.Phase == "swapped" || tx.Phase == "rolling_back") {
				if err := replacePluginDirWithBackup(dir, backup); err != nil {
					msg := "启动恢复故障插件更新失败：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, StateFaulted, msg
				}
				oldManifest, oldGrants, oldState, saveErr := restoreOldRecord(backupDigest)
				if saveErr != nil {
					msg := "启动回滚后保存旧记录失败：" + redact.Text(saveErr.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, StateFaulted, msg
				}
				if err := removeUpdateTx(dir); err != nil {
					msg := "启动已恢复旧版本，但事务记录未能清理：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, oldManifest, oldGrants, oldState, msg
				}
				msg := "启动检测到未完成回滚的故障更新，已自动恢复旧版本 " + oldManifest.Version
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return nil, oldManifest, oldGrants, oldState, msg
			}
			// For enabled plugins with a renderer entry, keep `.previous` and
			// the pending activation transaction until the renderer reports ready
			// (even if the crash happened between saveRecord and pending_activation).
			if tx.Phase != "committed" && rec.desired && manifest.Entry.HasActiveEntry() && backupMatchesOld {
				tx.Phase = "pending_activation"
				tx.NewRevision = revision
				tx.UpdatedAt = storage.SortableTime(m.now())
				if err := writeUpdateTx(dir, *tx); err != nil {
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, "无法保存重启后的插件激活事务："+redact.Text(err.Error()), m.now())
				}
				return tx, manifest, grants, state, ""
			}
			if backupOK {
				if err := removePluginDir(backup); err != nil {
					msg := "启动完成插件更新后旧备份未能清理：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, manifest, grants, state, msg
				}
			}
			if err := removeUpdateTx(dir); err != nil {
				msg := "启动完成插件更新后事务记录未能清理：" + redact.Text(err.Error())
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return tx, manifest, grants, state, msg
			}
			return nil, manifest, grants, state, ""
		}

		// Live directory already holds the verified old copy while DB still holds
		// NewVersion (crash between restoring files and persisting the old record).
		if mainMatchesOld {
			oldManifest, oldGrants, oldState, saveErr := restoreOldRecord(mainDigest)
			if saveErr != nil {
				msg := "启动回滚后保存旧记录失败：" + redact.Text(saveErr.Error())
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return tx, manifest, grants, StateFaulted, msg
			}
			if backupOK {
				if err := removePluginDir(backup); err != nil {
					msg := "启动恢复旧版本后旧备份未能清理：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return tx, oldManifest, oldGrants, oldState, msg
				}
			}
			if err := removeUpdateTx(dir); err != nil {
				msg := "启动恢复旧版本后事务记录未能清理：" + redact.Text(err.Error())
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return tx, oldManifest, oldGrants, oldState, msg
			}
			msg := "启动检测到未落库的插件回滚，已自动恢复旧版本 " + oldManifest.Version
			_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
			return nil, oldManifest, oldGrants, oldState, msg
		}

		// Live directory is missing or corrupt while DB holds NewVersion: roll
		// back both files and DB record to OldVersion from `.previous`.
		if backupMatchesOld {
			if err := replacePluginDirWithBackup(dir, backup); err != nil {
				msg := "启动回滚损坏的插件更新失败：" + redact.Text(err.Error())
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return tx, manifest, grants, StateFaulted, msg
			}
			oldManifest, oldGrants, oldState, saveErr := restoreOldRecord(backupDigest)
			if saveErr != nil {
				msg := "启动回滚后保存旧记录失败：" + redact.Text(saveErr.Error())
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return tx, manifest, grants, StateFaulted, msg
			}
			if err := removeUpdateTx(dir); err != nil {
				msg := "启动已恢复旧版本，但事务记录未能清理：" + redact.Text(err.Error())
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return tx, oldManifest, oldGrants, oldState, msg
			}
			msg := "启动检测到损坏的新版本更新，已自动恢复旧版本 " + oldManifest.Version
			_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
			return nil, oldManifest, oldGrants, oldState, msg
		}
		_ = removeUpdateTx(dir)
		return nil, manifest, grants, StateCorrupt, "启动检测到中断的插件更新且无法恢复旧版本"
	}

	if backupOK {
		expectedOld := rec.installDigest
		if expectedOld == "" {
			expectedOld = m.trustedPluginDigest(entry{
				manifest:         manifest,
				source:           rec.source,
				officialManifest: rec.officialManifest,
			})
		}
		backupDigest, dErr := DirDigest(backup)
		backupMatchesOld := expectedOld != "" && dErr == nil && backupDigest == expectedOld
		if mainOK {
			mainDigest, mainDigestErr := DirDigest(dir)
			mainMatchesOld := expectedOld != "" && mainDigestErr == nil && mainDigest == expectedOld
			if backupMatchesOld && !mainMatchesOld {
				if err := replacePluginDirWithBackup(dir, backup); err != nil {
					msg := "启动恢复旧插件目录失败：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return nil, manifest, grants, StateFaulted, msg
				}
				state = StateDisabled
			} else if mainMatchesOld {
				if err := removePluginDir(backup); err != nil {
					msg := "启动清理旧插件备份失败：" + redact.Text(err.Error())
					_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
					return nil, manifest, grants, state, msg
				}
			} else if expectedOld == "" {
				msg := "启动检测到旧插件备份但缺少可信摘要，已保留备份"
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return nil, manifest, grants, state, msg
			} else {
				msg := "启动检测到现有插件与旧插件备份均无法通过摘要校验，已保留备份"
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return nil, manifest, grants, StateCorrupt, msg
			}
		} else {
			if !backupMatchesOld {
				msg := "启动检测到旧插件备份摘要校验失败，已拒绝自动恢复"
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return nil, manifest, grants, StateCorrupt, msg
			}
			if err := replacePluginDirWithBackup(dir, backup); err != nil {
				msg := "启动恢复旧插件目录失败：" + redact.Text(err.Error())
				_ = recordActivity(ctx, m.db, rec.id, ActivityError, msg, m.now())
				return nil, manifest, grants, StateFaulted, msg
			}
			state = StateDisabled
		}
	}
	return nil, manifest, grants, state, ""
}

// trustedPluginDigest resolves a trusted content digest for item without ever
// hashing the live on-disk directory (which may already be corrupted).
func (m *Manager) trustedPluginDigest(item entry) string {
	if item.installDigest != "" {
		return item.installDigest
	}
	if item.source != SourceBundled {
		return ""
	}
	if signed := m.signedOfficialDigest(item); signed != "" {
		return signed
	}
	if m.bundled != nil {
		if set, err := m.bundled(); err == nil {
			if files, ok := set[item.manifest.ID]; ok {
				if bm, mErr := bundledManifest(item.manifest.ID, files); mErr == nil {
					if bm.Version == item.manifest.Version {
						return ContentDigest(files)
					}
					return ""
				}
			}
		}
	}
	if official := m.officialDigest(item.manifest, item.source); official != "" {
		return official
	}
	return ""
}

// rollbackOfficialUpdate undoes a committed official update whose enable or
// renderer activation failed: the `.previous` backup is first verified against
// the trusted previous digest, then swapped back into place and persisted using
// a non-canceled context. Holding installMu (the caller's) makes the whole
// sequence atomic against concurrent installs, updates and uninstalls.
//
// The restored result distinguishes "the old version is genuinely back" from
// "the backup was refused or could not be restored", because only the first is
// a rollback the caller may report as PLUGIN_UPDATE_ROLLED_BACK; the second
// marks the install corrupt and must surface a failure code instead.
func (m *Manager) rollbackOfficialUpdate(ctx context.Context, id, target, backup string, prevEntry entry, prevManifestBytes []byte, newManifest Manifest, newDigest string, enableErr error) (Plugin, bool, error) {
	rbCtx, rbCancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
	defer rbCancel()

	expectedOldDigest := m.trustedPluginDigest(prevEntry)
	prevEntry.installDigest = expectedOldDigest

	manifestRaw := prevManifestBytes
	if len(manifestRaw) == 0 && backup != "" {
		manifestRaw, _ = os.ReadFile(filepath.Join(backup, "plugin.json"))
	}
	rbTx := updateTransaction{
		PluginID:         id,
		Phase:            "rolling_back",
		OldVersion:       prevEntry.manifest.Version,
		OldName:          prevEntry.manifest.Name,
		OldManifest:      manifestRaw,
		OldCapabilities:  prevEntry.grants.Names(),
		OldSource:        prevEntry.source,
		OldInstallDigest: expectedOldDigest,
		OldOfficial:      append([]byte(nil), prevEntry.officialManifest...),
		OldDesired:       prevEntry.enabled,
		OldForced:        prevEntry.forced,
		OldInstalledAt:   storage.SortableTime(prevEntry.installed),
		NewVersion:       newManifest.Version,
		NewDigest:        newDigest,
		UpdatedAt:        storage.SortableTime(m.now()),
	}
	if writeErr := writeUpdateTx(target, rbTx); writeErr != nil {
		now := m.now()
		msg := "无法持久化插件回滚意图，已停止故障版本并保留旧版本备份以便重启恢复：" + redact.Text(writeErr.Error())
		m.mu.Lock()
		snapshot := prevEntry
		if cur := m.entries[id]; cur != nil {
			pending := rbTx
			cur.pendingUpdate = &pending
			cur.state = StateFaulted
			cur.enabled = prevEntry.enabled
			cur.errText = msg
			cur.updated = now
			snapshot = *cur
		}
		delete(m.tokens, id)
		host := m.host
		m.mu.Unlock()

		stCtx, stCancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		_ = setState(stCtx, m.db, id, StateFaulted, prevEntry.enabled, msg, now)
		_ = recordActivity(stCtx, m.db, id, ActivityError, msg, now)
		stCancel()
		m.releaseViews(id)
		m.releaseCommands(id)
		_ = m.releaseSessionWatches(rbCtx, id)
		_ = m.releaseLeases(rbCtx, id)
		_ = m.stopWorkWithReason(rbCtx, id, StopReasonUpdate)
		m.purgeStagedAndRecord(rbCtx, id, ActivityError, "插件已停止，但暂存附件未能清理：", now)
		m.notifyChange()
		return m.present(snapshot, host), false, apiError(http.StatusInternalServerError, "PLUGIN_UPDATE_ROLLBACK_FAILED", msg)
	}

	backupValid := false
	backupErrReason := ""
	if expectedOldDigest == "" {
		backupErrReason = "旧版本缺少可信摘要，已拒绝自动回滚"
	} else if backup == "" {
		backupErrReason = "旧版本备份目录缺失，无法自动回滚"
	} else if _, statErr := os.Lstat(backup); statErr != nil {
		backupErrReason = "旧版本备份目录不存在，无法自动回滚"
	} else if actualDigest, dErr := DirDigest(backup); dErr != nil {
		backupErrReason = "旧版本备份内容校验失败，已拒绝回滚"
	} else if actualDigest != expectedOldDigest {
		backupErrReason = "旧版本备份内容摘要与可信记录不一致，已拒绝回滚"
	} else {
		backupValid = true
	}

	restored := false
	recoverableFailure := false
	if backupValid {
		if err := replacePluginDirWithBackup(target, backup); err != nil {
			recoverableFailure = true
			backupErrReason = "无法将已校验的旧版本备份恢复到安装目录，已保留旧版本备份与更新事务以便重启重试：" + redact.Text(err.Error())
		} else {
			restored = true
		}
	}

	m.mu.Lock()
	var corruptRecord *record
	if restored {
		prev := prevEntry
		prev.state = StateDisabled
		prev.enabled = prevEntry.enabled
		prev.pendingUpdate = nil
		prev.revision = m.nextRevisionLocked()
		prev.updated = m.now()
		m.entries[id] = &prev
	} else if recoverableFailure && m.entries[id] != nil {
		cur := m.entries[id]
		pending := rbTx
		cur.state = StateFaulted
		cur.enabled = prevEntry.enabled
		cur.pendingUpdate = &pending
		cur.errText = backupErrReason
		cur.updated = m.now()
	} else if cur := m.entries[id]; cur != nil {
		cur.state = StateCorrupt
		cur.enabled = false
		cur.pendingUpdate = nil
		if backupErrReason == "" {
			backupErrReason = "新版本回滚失败，且旧版本备份无法恢复"
		}
		cur.errText = backupErrReason
		cur.updated = m.now()
		curManifestRaw, _ := os.ReadFile(filepath.Join(target, "plugin.json"))
		if len(curManifestRaw) == 0 {
			curManifestRaw = mustJSON(map[string]any{"id": cur.manifest.ID, "name": cur.manifest.Name, "version": cur.manifest.Version})
		}
		corruptRecord = &record{
			id:               cur.manifest.ID,
			name:             cur.manifest.Name,
			version:          cur.manifest.Version,
			manifest:         curManifestRaw,
			capabilities:     cur.grants.Names(),
			source:           cur.source,
			installDigest:    cur.installDigest,
			officialManifest: cur.officialManifest,
			desired:          false,
			state:            StateCorrupt,
			err:              backupErrReason,
			installedAt:      cur.installed,
			updatedAt:        cur.updated,
		}
	}
	delete(m.tokens, id)
	snapshot := prevEntry
	if !restored {
		if cur := m.entries[id]; cur != nil {
			snapshot = *cur
		}
	}
	host := m.host
	m.mu.Unlock()

	cleanupTransaction := true
	if restored {
		if len(manifestRaw) == 0 {
			manifestRaw, _ = os.ReadFile(filepath.Join(target, "plugin.json"))
		}
		if len(manifestRaw) == 0 {
			manifestRaw = mustJSON(map[string]any{"id": prevEntry.manifest.ID, "name": prevEntry.manifest.Name, "version": prevEntry.manifest.Version})
		}
		prevStored := record{
			id:               prevEntry.manifest.ID,
			name:             prevEntry.manifest.Name,
			version:          prevEntry.manifest.Version,
			manifest:         manifestRaw,
			capabilities:     prevEntry.grants.Names(),
			source:           prevEntry.source,
			installDigest:    prevEntry.installDigest,
			officialManifest: prevEntry.officialManifest,
			desired:          prevEntry.enabled,
			state:            StateDisabled,
			installedAt:      prevEntry.installed,
			updatedAt:        m.now(),
		}
		if saveErr := saveRecord(rbCtx, m.db, prevStored); saveErr != nil {
			// Keep the rolling_back transaction marker on disk so the next startup
			// finishes persisting the old record instead of leaving DB on NewVersion.
			_ = recordActivity(rbCtx, m.db, id, ActivityError, "回滚后旧版本状态未能完整落盘："+redact.Text(saveErr.Error()), m.now())
			cleanupTransaction = false
		}
		if prevEntry.enabled {
			if _, enableOldErr := m.enable(rbCtx, id, prevEntry.forced); enableOldErr != nil {
				_ = recordActivity(rbCtx, m.db, id, ActivityError, "旧版本已恢复但重新启用失败："+redact.Text(enableOldErr.Error()), m.now())
			}
		}
	} else if recoverableFailure {
		now := m.now()
		stCtx, stCancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		if stateErr := setState(stCtx, m.db, id, StateFaulted, prevEntry.enabled, backupErrReason, now); stateErr != nil {
			_ = recordActivity(stCtx, m.db, id, ActivityError, "回滚未能恢复文件，且故障状态未能落库，已保留更新事务与旧版本备份："+redact.Text(stateErr.Error()), now)
		} else {
			_ = recordActivity(stCtx, m.db, id, ActivityError, backupErrReason, now)
		}
		stCancel()
		cleanupTransaction = false
	} else {
		if corruptRecord != nil {
			if saveErr := saveRecord(rbCtx, m.db, *corruptRecord); saveErr != nil {
				cleanupTransaction = false
				_ = recordActivity(rbCtx, m.db, id, ActivityError, "无法保存插件损坏状态，已保留更新事务与备份："+redact.Text(saveErr.Error()), m.now())
			}
		}
	}
	if cleanupTransaction {
		_ = removeUpdateTx(target)
	}
	message := fmt.Sprintf("已自动回滚到旧版本 %s：%s", prevEntry.manifest.Version, redact.Text(enableErr.Error()))
	code := "PLUGIN_UPDATE_ROLLED_BACK"
	if !restored {
		message = fmt.Sprintf("%s（触发原因：%s）", backupErrReason, redact.Text(enableErr.Error()))
		code = "PLUGIN_UPDATE_ROLLBACK_FAILED"
	}
	_ = recordActivity(rbCtx, m.db, id, ActivityError, message, m.now())
	m.mu.Lock()
	if cur := m.entries[id]; cur != nil {
		cur.errText = message
		cur.updated = m.now()
		snapshot = *cur
	}
	host = m.host
	m.mu.Unlock()
	m.notifyChange()
	return m.present(snapshot, host), restored, apiError(http.StatusInternalServerError, code, message)
}

func computeUpdatedGrants(existing Grants, manifest Manifest, grantAdded bool) (Grants, error) {
	declared, err := ParseCapabilities(manifest.Capabilities)
	if err != nil {
		return Grants{}, apiError(http.StatusBadGateway, "PLUGIN_MANIFEST_INVALID", redact.Text(err.Error()))
	}
	if grantAdded {
		return declared, nil
	}
	// Preserve only previously granted capabilities that are still declared.
	declaredSet := make(map[string]bool, len(declared.Names()))
	for _, name := range declared.Names() {
		declaredSet[name] = true
	}
	kept := make([]string, 0, len(existing.Names()))
	for _, name := range existing.Names() {
		if declaredSet[name] {
			kept = append(kept, name)
		}
	}
	return ParseCapabilities(kept)
}

func renamePluginDir(src, dst string) error {
	return pluginRenamePath(src, dst)
}

func readBoundedBytes(r io.Reader, limit int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(r, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > limit {
		return nil, errors.New("response exceeds size limit")
	}
	if !utf8.Valid(data) {
		return nil, errors.New("response is not valid UTF-8")
	}
	return data, nil
}

func (m *Manager) handleUpdateStatus(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, http.StatusOK, m.UpdateStatus())
}

func (m *Manager) handleUpdateCheck(w http.ResponseWriter, r *http.Request) {
	status, err := m.CheckUpdates(r.Context())
	if err != nil {
		fail(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, status)
}

func (m *Manager) handleUpdateApply(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	var req UpdateRequest
	if r.Body != nil {
		raw, err := io.ReadAll(io.LimitReader(r.Body, 64<<10))
		if err != nil {
			httpx.Fail(w, http.StatusBadRequest, "INVALID_INPUT", "无法读取请求内容")
			return
		}
		if trimmed := bytes.TrimSpace(raw); len(trimmed) > 0 {
			dec := json.NewDecoder(bytes.NewReader(trimmed))
			dec.DisallowUnknownFields()
			if err := dec.Decode(&req); err != nil {
				httpx.Fail(w, http.StatusBadRequest, "INVALID_INPUT", "插件更新请求参数格式无效")
				return
			}
		}
	}
	plugin, err := m.ApplyUpdate(r.Context(), id, req)
	if err != nil {
		fail(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, plugin)
}

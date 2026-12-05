package plugins

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"enhancedkimi/internal/httpx"
	"enhancedkimi/internal/redact"
)

// devWatchInterval is how often a watched source directory is re-hashed. Fast
// enough to feel live during plugin development, slow enough that a build tool
// writing several files in a burst is picked up in one pass.
const devWatchInterval = 500 * time.Millisecond

// devWatch represents one watched local plugin source directory. The digest is
// the same canonical directory digest an install stores, so "changed" means
// exactly "the next install would produce different bytes".
type devWatch struct {
	PluginID   string    `json:"pluginId"`
	SourceDir  string    `json:"sourceDir"`
	StartedAt  time.Time `json:"startedAt"`
	LastChange time.Time `json:"lastChange,omitempty"`
	LastError  string    `json:"lastError,omitempty"`

	cancel context.CancelFunc
}

// StartDevWatch watches a local plugin's source directory and hot-reloads the
// installed copy whenever the source content digest changes. The reload reuses
// the ordinary local-install commit path, so grants, consent and integrity
// checks all apply as if the user had reinstalled by hand.
func (m *Manager) StartDevWatch(ctx context.Context, id, sourceDir string) (DevWatchState, error) {
	if m.safe() {
		return DevWatchState{}, apiError(http.StatusConflict, "SAFE_MODE", "安全模式下无法开启插件开发监听")
	}
	sourceDir = strings.TrimSpace(sourceDir)
	if sourceDir == "" {
		return DevWatchState{}, apiError(http.StatusBadRequest, "PLUGIN_DEV_WATCH_SOURCE", "缺少插件源码目录")
	}
	abs, err := filepath.Abs(sourceDir)
	if err != nil {
		return DevWatchState{}, apiError(http.StatusBadRequest, "PLUGIN_DEV_WATCH_SOURCE", "插件源码目录无效")
	}
	if info, statErr := os.Stat(abs); statErr != nil || !info.IsDir() {
		return DevWatchState{}, apiError(http.StatusBadRequest, "PLUGIN_DEV_WATCH_SOURCE", "插件源码目录不存在或不是目录")
	}
	if _, err := os.Stat(filepath.Join(abs, "plugin.json")); err != nil {
		return DevWatchState{}, apiError(http.StatusBadRequest, "PLUGIN_DEV_WATCH_SOURCE", "插件源码目录缺少 plugin.json")
	}

	m.mu.Lock()
	item, ok := m.entries[id]
	closed := m.closed
	var source string
	if ok && item != nil {
		source = item.source
	}
	m.mu.Unlock()
	if closed {
		return DevWatchState{}, m.closedError()
	}
	if !ok {
		return DevWatchState{}, apiError(http.StatusNotFound, "PLUGIN_NOT_FOUND", "插件未安装")
	}
	if source != SourceLocal {
		return DevWatchState{}, apiError(http.StatusConflict, "PLUGIN_DEV_WATCH_UNSUPPORTED", "只有本地安装的插件支持开发监听")
	}

	baseline, err := localDirectoryDigest(abs)
	if err != nil {
		return DevWatchState{}, apiError(http.StatusBadRequest, "PLUGIN_DEV_WATCH_SOURCE", "无法读取插件源码目录："+redact.Text(err.Error()))
	}

	m.devWatchMu.Lock()
	defer m.devWatchMu.Unlock()
	if m.closedFlag.Load() {
		return DevWatchState{}, m.closedError()
	}
	if existing, watching := m.devWatches[id]; watching {
		if existing.SourceDir == abs {
			return m.devWatchState(existing), nil
		}
		existing.cancel()
	}
	watchCtx, cancel := context.WithCancel(context.Background())
	watch := &devWatch{PluginID: id, SourceDir: abs, StartedAt: m.now(), cancel: cancel}
	if m.devWatches == nil {
		m.devWatches = map[string]*devWatch{}
	}
	m.devWatches[id] = watch
	go m.runDevWatch(watchCtx, watch, baseline)
	return m.devWatchState(watch), nil
}

// StopDevWatch stops watching one plugin. Stopping something that was never
// watched is reported as not-found so the caller can tell the two apart.
func (m *Manager) StopDevWatch(id string) (DevWatchState, error) {
	m.devWatchMu.Lock()
	defer m.devWatchMu.Unlock()
	watch, ok := m.devWatches[id]
	if !ok {
		return DevWatchState{}, apiError(http.StatusNotFound, "PLUGIN_DEV_WATCH_INACTIVE", "该插件没有正在运行的开发监听")
	}
	delete(m.devWatches, id)
	watch.cancel()
	return m.devWatchState(watch), nil
}

// DevWatches lists the running watches.
func (m *Manager) DevWatches() []DevWatchState {
	m.devWatchMu.Lock()
	defer m.devWatchMu.Unlock()
	out := make([]DevWatchState, 0, len(m.devWatches))
	for _, watch := range m.devWatches {
		out = append(out, m.devWatchState(watch))
	}
	return out
}

// DevWatchState is one row of the dev-watch list endpoint.
type DevWatchState struct {
	PluginID   string    `json:"pluginId"`
	SourceDir  string    `json:"sourceDir"`
	StartedAt  time.Time `json:"startedAt"`
	LastChange time.Time `json:"lastChange,omitempty"`
	LastError  string    `json:"lastError,omitempty"`
}

func (m *Manager) devWatchState(watch *devWatch) DevWatchState {
	state := DevWatchState{
		PluginID:  watch.PluginID,
		SourceDir: watch.SourceDir,
		StartedAt: watch.StartedAt,
	}
	if !watch.LastChange.IsZero() {
		state.LastChange = watch.LastChange
	}
	state.LastError = watch.LastError
	return state
}

func (m *Manager) closedManager() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.closed
}

// runDevWatch polls the source directory until the watch is cancelled or the
// manager closes. A digest change triggers the same staged local reinstall the
// manual install path uses; a failure is recorded on the watch and in the
// activity log, and polling continues.
func (m *Manager) runDevWatch(ctx context.Context, watch *devWatch, baseline string) {
	ticker := time.NewTicker(devWatchInterval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
		m.mu.Lock()
		item, ok := m.entries[watch.PluginID]
		installed := false
		var installedSource string
		if ok && item != nil {
			installedSource = item.source
			installed = true
		}
		closed := m.closed
		m.mu.Unlock()
		if closed || !installed || installedSource != SourceLocal {
			// The plugin was uninstalled or replaced; stop only if this watcher is still current.
			m.devWatchMu.Lock()
			if m.devWatches[watch.PluginID] == watch {
				delete(m.devWatches, watch.PluginID)
			}
			m.devWatchMu.Unlock()
			return
		}
		digest, err := localDirectoryDigest(watch.SourceDir)
		if err != nil {
			m.recordDevWatchProblem(watch, "无法读取插件源码目录："+redact.Text(err.Error()))
			continue
		}
		if digest == baseline {
			m.clearDevWatchError(watch)
			continue
		}
		if err := m.reloadDevWatchedPlugin(ctx, watch, digest); err != nil {
			if errors.Is(err, errDevWatchDeferredSafeMode) {
				// Keep baseline unchanged while safe mode defers reloading, so
				// leaving safe mode immediately picks up the pending source change.
				continue
			}
			m.recordDevWatchProblem(watch, "热更新失败："+redact.Text(err.Error()))
			baseline = digest
			continue
		}
		baseline = digest
		m.devWatchMu.Lock()
		watch.LastChange = m.now()
		watch.LastError = ""
		m.devWatchMu.Unlock()
	}
}

var errDevWatchDeferredSafeMode = errors.New("safe mode active")

// reloadDevWatchedPlugin reinstalls the watched local plugin from its source
// directory. It holds installMu across validation, commit and re-enable so the
// reload cannot interleave with StopDevWatch, SafeMode, uninstall or another
// install, and preserves the plugin's running state across hot reloads.
func (m *Manager) reloadDevWatchedPlugin(ctx context.Context, watch *devWatch, digest string) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if m.safe() {
		return errDevWatchDeferredSafeMode
	}
	staged, err := m.preparePackage(watch.SourceDir)
	if err != nil {
		return err
	}
	defer os.RemoveAll(staged.dir)
	if err := staged.validate(); err != nil {
		return err
	}
	stagedDigest, err := localDirectoryDigest(staged.pluginDir())
	if err != nil {
		return err
	}
	staged.digest = stagedDigest
	if staged.manifest.ID != watch.PluginID {
		return fmt.Errorf("插件源码清单 ID %s 与被监视插件 %s 不一致，已停止监听", staged.manifest.ID, watch.PluginID)
	}

	m.installMu.Lock()
	defer m.installMu.Unlock()

	if ctx.Err() != nil {
		return nil
	}
	m.devWatchMu.Lock()
	stillOwned := m.devWatches[watch.PluginID] == watch
	m.devWatchMu.Unlock()
	if !stillOwned {
		return nil
	}
	if m.safe() {
		return errDevWatchDeferredSafeMode
	}

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return m.closedError()
	}
	item, ok := m.entries[watch.PluginID]
	var currentVersion string
	var grants Grants
	var wasEnabled, wasForced bool
	if ok && item != nil {
		if item.source != SourceLocal {
			m.mu.Unlock()
			return errors.New("插件来源已变更，跳过开发热更新")
		}
		currentVersion = item.manifest.Version
		grants = item.grants
		wasEnabled = item.state == StateEnabled || item.enabled
		wasForced = item.forced
	}
	m.mu.Unlock()
	if !ok {
		return errors.New("插件已不存在")
	}

	// Grants survive a reload, but only the subset the new manifest still
	// declares. A capability the developer removed from plugin.json must not ride
	// along in the entry or the stored record.
	declared, declaredErr := ParseCapabilities(staged.manifest.Capabilities)
	if declaredErr != nil {
		return declaredErr
	}
	stillDeclared := make(map[string]bool, len(declared.Names()))
	for _, name := range declared.Names() {
		stillDeclared[name] = true
	}
	kept := make([]string, 0, len(grants.Names()))
	for _, name := range grants.Names() {
		if stillDeclared[name] {
			kept = append(kept, name)
		}
	}
	grants, _ = ParseCapabilities(kept)

	commitCtx, commitCancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
	defer commitCancel()
	if _, _, err := m.commitLocalInstallLocked(commitCtx, staged, grants); err != nil {
		return err
	}
	if wasEnabled && !m.safe() {
		if _, err := m.enable(commitCtx, watch.PluginID, wasForced); err != nil {
			return err
		}
	}
	_ = recordActivity(commitCtx, m.db, watch.PluginID, ActivityDevWatch, fmt.Sprintf("开发监听已热更新 %s（原版本 %s）", staged.manifest.Version, currentVersion), m.now())
	m.notifyChange()
	return nil
}

func (m *Manager) recordDevWatchProblem(watch *devWatch, message string) {
	m.devWatchMu.Lock()
	watch.LastError = message
	m.devWatchMu.Unlock()
	_ = recordActivity(context.Background(), m.db, watch.PluginID, ActivityError, message, m.now())
}

func (m *Manager) clearDevWatchError(watch *devWatch) {
	m.devWatchMu.Lock()
	defer m.devWatchMu.Unlock()
	if watch.LastError != "" {
		watch.LastError = ""
	}
}

// stopAllDevWatches cancels every running watch. Close calls it; individual
// uninstalls go through StopDevWatch instead.
func (m *Manager) stopAllDevWatches() {
	m.devWatchMu.Lock()
	watches := make([]*devWatch, 0, len(m.devWatches))
	for _, watch := range m.devWatches {
		watches = append(watches, watch)
	}
	m.devWatches = map[string]*devWatch{}
	m.devWatchMu.Unlock()
	for _, watch := range watches {
		watch.cancel()
	}
}

func (m *Manager) handleDevWatchList(w http.ResponseWriter, r *http.Request) {
	httpx.JSON(w, http.StatusOK, map[string]any{"items": m.DevWatches()})
}

func (m *Manager) handleDevWatchStart(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	var body struct {
		SourceDir string `json:"sourceDir"`
	}
	if !httpx.Decode(w, r, &body) {
		return
	}
	state, err := m.StartDevWatch(r.Context(), id, body.SourceDir)
	if err != nil {
		fail(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, state)
}

func (m *Manager) handleDevWatchStop(w http.ResponseWriter, r *http.Request) {
	id := strings.TrimSpace(r.PathValue("id"))
	state, err := m.StopDevWatch(id)
	if err != nil {
		fail(w, err)
		return
	}
	httpx.JSON(w, http.StatusOK, state)
}

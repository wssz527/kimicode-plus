package desktop

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf8"

	"enhancedkimi/internal/cache"
	"enhancedkimi/internal/credentials"
	"enhancedkimi/internal/extbridge"
	"enhancedkimi/internal/httpx"
	"enhancedkimi/internal/platform"
	"enhancedkimi/internal/redact"
	"enhancedkimi/internal/storage"
	"enhancedkimi/internal/updater"
)

type PlannerActions interface {
	PlannerAction(context.Context, string, json.RawMessage) (any, error)
	PlannerThreads(context.Context) (any, error)
}

type SchedulerActions interface {
	SchedulerAction(ctx context.Context, pluginID, action string, payload json.RawMessage) (any, error)
}

// AddonFeatureState are the optional surfaces kept out of the core product.
// Both default to false: an unset or unreadable row never enables an addon.
type AddonFeatureState struct {
	Planner      bool `json:"planner"`
	MultiSession bool `json:"multiSession"`
}

type cachedTurnMessages struct {
	messages []NativeMessage
	errorMsg *NativeMessage
}

type cachedSession struct {
	session                 NativeSession
	turns                   []NativeTurn
	turnsKnown              bool
	turnsRevision           uint64
	renderedTurns           map[string]cachedTurnMessages
	turnOrigins             map[string]*NativeTurnOrigin
	turnOriginsRevision     uint64
	turnOriginsVersion      int64
	interactions            map[string]NativeInteraction
	tasks                   map[string]NativeTask
	tasksKnown              map[string]bool
	subagentTurns           map[string]string
	baseState               *sessionState
	liveForeground          string
	liveEpoch               uint64
	ignoreTurnActivity      bool
	approvals               []NativeApproval
	agent                   *NativeAgentState
	todos                   []NativeTodoItem
	notices                 []NativeNotice
	turnsError              string
	goal                    json.RawMessage
	goalKnown               bool
	goalEpoch               uint64
	goalEndpointMissing     bool
	queuedInput             bool
	revision                uint64
	interactionRevision     uint64
	liveInteractionsCurrent bool
	lastActivity            time.Time
	lastAccess              time.Time
}

type NativeService struct {
	db     *sql.DB
	kap    *KAPClient
	bus    *EventBus
	cwd    string
	safe   func() bool
	ctx    context.Context
	cancel context.CancelFunc

	mediaReads  chan struct{}
	mediaThumbs mediaThumbCache

	openEndpointMu sync.Mutex
	openEndpoint   *sessionOpenLookup

	mu                        sync.Mutex
	nextSessionViewSeq        uint64
	sessionViewSeq            map[string]uint64
	sessionReads              map[string]int
	archivedSessions          map[string]time.Time
	releasedInteractions      map[string]map[string]NativeInteraction
	removedTurns              map[string]map[string]bool
	configSaveMu              sync.Mutex
	automationMu              sync.Mutex
	sessionHoldMu             sync.Mutex
	sessionSending            map[string]int
	compactionMu              sync.Mutex
	commitGateMu              sync.Mutex
	automationPausedForSwitch bool
	automationCommitWG        sync.WaitGroup
	accountConsumeMu          sync.Mutex
	inFlightAccountConsume    map[string]bool
	automationWake            chan struct{}
	featureMu                 sync.Mutex
	cacheMu                   sync.Mutex
	providerModelsSemOnce     sync.Once
	providerModelsSem         chan struct{}
	publicModelCatalog        publicModelCatalog
	watchMu                   sync.Mutex
	// watchOpMu serializes subscribe and unsubscribe transitions. It is separate
	// from watchMu because one transition includes a network call: holding the
	// reference map only while it is read would let a second caller see a
	// reference for a subscription the official side has not accepted yet, and
	// answer "watching" for a stream that never opened.
	watchOpMu sync.Mutex
	promptMu  sync.Mutex
	prompts   map[promptKey]*promptReceipt
	wg        sync.WaitGroup
	cache     map[string]cachedSession
	// watchRefs counts the consumers of each session's official event stream.
	// The KAP subscription is opened for the first consumer and closed when the
	// last one releases, so one pane closing cannot stop another's updates.
	watchRefs      map[string]int
	agentWatchRefs map[string]map[string]int
	taskWatchRefs  map[watchedTaskKey]int
	// Replay generation each recorded interest was subscribed with. handleReplay
	// rejections compare them against the generation the official side rejected,
	// so a stale ACK cannot clear counts that a later caller re-subscribed.
	taskWatchGens     map[watchedTaskKey]uint64
	agentWatchGens    map[string]map[string]uint64
	internalWatchGens map[string]uint64
	// internalWatches names the sessions an internal module (automation,
	// keepalive, recovery) keeps listening to. It is a set rather than a count
	// because those modules re-assert the same interest on every tick and never
	// pair it with a release, so a count would grow without bound. A session in
	// this set keeps its subscription open across a plugin's last unwatch, which
	// is what stops a plugin from silencing automation for the whole process.
	internalWatches map[string]bool
	onWatchDropped  func(kind, sessionID string, agentIDs []string, taskID string)
	// store is the session-record metrics layer. It is created lazily because the
	// official records directory may not exist yet.
	store    *cache.Store
	cacheErr error
	// verifyWindow / verifyPoll override the keepalive closed-loop timings. Tests
	// shorten them; production leaves them zero so the defaults apply.
	verifyWindow         time.Duration
	verifyPoll           time.Duration
	planner              PlannerActions
	scheduler            SchedulerActions
	updater              *updater.Manager
	hostUI               *HostUIManager
	attach               AttachConfig
	attachOpMu           sync.Mutex
	reattachMu           sync.Mutex
	reattachPending      bool
	reattachRunning      bool
	lastReattachDaily    bool
	lastReattachDailySet bool
	reattachFn           func(context.Context, AttachOptions) (*AttachResult, error)
	// quota is the balance layer. It owns no timer: a plugin asks for a refresh and
	// that is the only thing that makes a request.
	quota *quotaService

	contractAppVersion string
	contractElectron   string
	contractUpdatedAt  string
	domProbes          map[string]ContractProbe

	vault                *credentials.Vault
	accountVault         *credentials.KimiAccountVault
	accountMu            sync.Mutex
	switchMu             sync.RWMutex
	switchSeq            uint64
	switchPauseCount     int
	pendingSwitch        *pendingSwitchState
	addFlow              *AccountAddFlow
	writeAccountFileHook func(target string, data []byte) error
	oauthLockTimeout     time.Duration
	cliDetector          func(ctx context.Context) bool
	cliDetectMu          sync.Mutex
	cliDetectAt          time.Time
	cliDetectRunning     bool
	hostPIDProvider      func() int
	quotaHTTPOnce        sync.Once
	quotaHTTPClient      *http.Client
	turnOriginVersion    atomic.Int64
	// recoveryDiscovery tracks the last bounded cross-session 429 sweep so a
	// closed recovery page cannot trigger a session-list request storm.
	recoveryDiscoveryAt            time.Time
	recoveryDiscoveryLastStartedAt time.Time
	recoveryDiscovery              *recoveryDiscoveryState

	codeUsageEndpointOverride string

	idleRunMu       sync.Mutex
	idleStateMu     sync.Mutex
	idleMu          sync.Mutex
	idleInFlight    map[string]idleInFlightState
	idleConfigCache map[string]any
	idleConfigAt    time.Time

	extBridgeEditMu           sync.Mutex
	extBridgeMu               sync.Mutex
	extBridge                 *extbridge.Manager
	extBridgeCachedCatalog    configSnapshot
	extBridgeClient           *http.Client
	extBridgeDefaultClient    *http.Client
	extBridgeDefaultTransport *http.Transport
	idleVerifyPoll            time.Duration
	intentPrunedAt            time.Time
}

const addonFeaturesKey = "features"

func (s *NativeService) addonFeatures(ctx context.Context) (AddonFeatureState, error) {
	state := AddonFeatureState{}
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT data FROM native_state WHERE key=?`, addonFeaturesKey).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return state, nil
	}
	if err != nil {
		return state, err
	}
	if err = json.Unmarshal([]byte(raw), &state); err != nil {
		return AddonFeatureState{}, errors.New("附加功能设置无法读取，请重新保存")
	}
	return state, nil
}

func (s *NativeService) storeAddonFeatures(ctx context.Context, state AddonFeatureState) error {
	data, err := json.Marshal(state)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data`, addonFeaturesKey, string(data))
	return err
}

func (s *NativeService) setAddonFeatures(ctx context.Context, payload json.RawMessage) (AddonFeatureState, error) {
	s.featureMu.Lock()
	defer s.featureMu.Unlock()
	state, err := s.addonFeatures(ctx)
	if err != nil {
		return state, err
	}
	previous := state
	if err = json.Unmarshal(payload, &state); err != nil {
		return previous, errors.New("附加功能设置格式无效")
	}
	if err = s.storeAddonFeatures(ctx, state); err != nil {
		return previous, err
	}
	if state != previous {
		s.bus.Publish("features", state)
	}
	return state, nil
}

func NewNativeService(db *sql.DB, kap *KAPClient, cwd string, safe func() bool) (*NativeService, error) {
	if err := storage.Migrate(db, "native_service", []string{
		`CREATE TABLE native_state(key TEXT PRIMARY KEY,data TEXT NOT NULL)`,
		`CREATE TABLE automation_intents(id TEXT PRIMARY KEY,kind TEXT NOT NULL,host_id TEXT NOT NULL,session_id TEXT NOT NULL,model_id TEXT NOT NULL,context_revision TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,result TEXT NOT NULL DEFAULT '')`,
		`CREATE TABLE kimi_accounts(id TEXT PRIMARY KEY,user_id TEXT NOT NULL UNIQUE,label TEXT NOT NULL DEFAULT '',nickname TEXT NOT NULL DEFAULT '',avatar TEXT NOT NULL DEFAULT '',plan TEXT NOT NULL DEFAULT '',region TEXT NOT NULL DEFAULT '',oauth_key TEXT NOT NULL DEFAULT 'kimi-code',oauth_host TEXT NOT NULL DEFAULT '',base_url TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT 'ready',status_reason TEXT NOT NULL DEFAULT '',quota_json TEXT NOT NULL DEFAULT '',models_json TEXT NOT NULL DEFAULT '',last_seen_at TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL)`,
		`CREATE TABLE session_keepalive_state(session_id TEXT PRIMARY KEY,mode TEXT NOT NULL DEFAULT 'default',target_count INTEGER NOT NULL DEFAULT 2,until_at TEXT NOT NULL DEFAULT '',used_count INTEGER NOT NULL DEFAULT 0,anchor_at TEXT NOT NULL DEFAULT '',last_keepalive_at TEXT NOT NULL DEFAULT '',last_keepalive_turn_id TEXT NOT NULL DEFAULT '',last_result TEXT NOT NULL DEFAULT '',last_note TEXT NOT NULL DEFAULT '',stopped_reason TEXT NOT NULL DEFAULT '',stopped_detail TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT '')`,
		`ALTER TABLE session_keepalive_state ADD COLUMN retry_at TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE session_keepalive_state ADD COLUMN spent_tokens INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE session_keepalive_state ADD COLUMN misses INTEGER NOT NULL DEFAULT 0`,
		`ALTER TABLE session_keepalive_state ADD COLUMN last_prompt TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE session_keepalive_state ADD COLUMN last_request_at TEXT NOT NULL DEFAULT ''`,
		`UPDATE session_keepalive_state SET mode='off', until_at='', stopped_reason='legacy_until_removed', stopped_detail='旧版截止时刻保活已停用，请重新选择保活次数' WHERE mode='until'`,
		`CREATE INDEX automation_intents_session_created ON automation_intents(kind,session_id,created_at)`,
		`CREATE INDEX automation_intents_kind_state_updated ON automation_intents(kind,state,updated_at)`,
		`CREATE INDEX automation_intents_updated ON automation_intents(updated_at)`,
		`ALTER TABLE kimi_accounts ADD COLUMN credential_version TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE session_keepalive_state ADD COLUMN lease_id TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE session_keepalive_state ADD COLUMN binding_json TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE session_keepalive_state ADD COLUMN anchor_source TEXT NOT NULL DEFAULT ''`,
		`ALTER TABLE automation_intents ADD COLUMN guard_json TEXT NOT NULL DEFAULT ''`,
		`CREATE TABLE extbridge_settings(id INTEGER PRIMARY KEY CHECK(id=1),config_json TEXT NOT NULL,updated_at TEXT NOT NULL)`,
	}); err != nil {
		return nil, err
	}
	// automation_intents timestamps are ordered as text (the cooldown, supersede and
	// restart queries all compare them), so legacy variable-width rows are rewritten.
	if err := storage.BackfillSortableTimes(context.Background(), db, []storage.TimeColumn{
		{Table: "automation_intents", Column: "created_at"},
		{Table: "automation_intents", Column: "updated_at"},
	}); err != nil {
		return nil, err
	}
	ctx, cancel := context.WithCancel(context.Background())
	service := &NativeService{automationWake: make(chan struct{}, 1), db: db, kap: kap, bus: NewEventBus(), cwd: cwd, safe: safe, ctx: ctx, cancel: cancel, cache: map[string]cachedSession{}, sessionViewSeq: map[string]uint64{}}
	service.mediaReads = make(chan struct{}, 2)
	service.quota = newQuotaService(service)
	if kap != nil {
		kap.SetOnReplayRejected(service.handleReplayRejectedGens)
		kap.onDisconnect = service.invalidateConnection
	}
	if err := recoverAutomationIntentsOnStartup(ctx, db, time.Now().UTC()); err != nil {
		cancel()
		return nil, err
	}
	if _, err := db.ExecContext(ctx, `UPDATE session_keepalive_state SET last_result='unknown',last_note='核心重启后等待下一次真实请求',stopped_reason='unconfirmed',stopped_detail='重启前的保活请求尚未核实，等待下一次真实请求' WHERE last_result IN ('sent','acknowledged')`); err != nil {
		cancel()
		return nil, err
	}
	go kap.RunEvents(ctx, service.applyFrame)
	service.wg.Add(1)
	go func() {
		defer service.wg.Done()
		service.runAutomation()
	}()
	if runHostAttachWatcher != nil {
		service.wg.Add(1)
		go func() {
			defer service.wg.Done()
			runHostAttachWatcher(service)
		}()
	}
	return service, nil
}

func (s *NativeService) Close() {
	s.closeExtBridge()
	s.cancel()
	s.mediaThumbs.close()
	// Release in-flight event long-polls first: they wait up to the client
	// timeout, and shutdown must not sit on that deadline.
	s.bus.Close()
	// Unblock the event reader before waiting for workers. The peer can stay
	// open across a core restart, so do not wait for a close handshake here.
	s.kap.mu.Lock()
	socket := s.kap.socket
	s.kap.socket = nil
	s.kap.mu.Unlock()
	if socket != nil {
		_ = socket.CloseNow()
	}
	s.wg.Wait()
}

func (s *NativeService) UsePlanner(planner PlannerActions) {
	if aware, ok := planner.(interface {
		UseWorkspace(func(context.Context, string) (string, error))
	}); ok {
		aware.UseWorkspace(s.plannerWorkspace)
	}
	s.mu.Lock()
	s.planner = planner
	s.mu.Unlock()
}

func (s *NativeService) UseScheduler(scheduler SchedulerActions) {
	s.mu.Lock()
	s.scheduler = scheduler
	s.mu.Unlock()
}

func (s *NativeService) UseUpdater(manager *updater.Manager) {
	s.mu.Lock()
	s.updater = manager
	s.mu.Unlock()
}

// UseOnWatchDropped registers a callback (typically plugins.Manager.DropWatch)
// invoked when the official KAP server rejects a replayed subscription on
// reconnect so plugin-layer reference counts stay consistent with NativeService.
func (s *NativeService) UseOnWatchDropped(fn func(kind, sessionID string, agentIDs []string, taskID string)) {
	s.watchMu.Lock()
	s.onWatchDropped = fn
	s.watchMu.Unlock()
}

// WatchActive reports whether the underlying KAP client currently tracks an
// active subscription for the given session agent or background task.
func (s *NativeService) WatchActive(kind, sessionID, agentID, taskID string) bool {
	return s != nil && s.kap != nil && s.kap.watchActive(kind, sessionID, agentID, taskID)
}

// WatchGen reports the replay generation of the given subscription (0 when not
// tracked), so callers can tell a fresh subscribe from an older one that a
// reconnect replay may still be rejecting.
func (s *NativeService) WatchGen(kind, sessionID, agentID, taskID string) uint64 {
	if s == nil || s.kap == nil {
		return 0
	}
	switch kind {
	case "task":
		return s.kap.TaskWatchGen(sessionID, agentID, taskID)
	case "session":
		return s.kap.SessionAgentWatchGen(sessionID, agentID)
	default:
		return 0
	}
}

func (s *NativeService) handleReplayRejected(kind, sessionID string, agentIDs []string, taskID string) {
	// Only the KAP replay loop knows which generation the official side
	// actually rejected; this signature has no generation, so it falls back to
	// the KAP view: entries still tracked by the client are treated as live and
	// survive, entries the client already dropped are cleaned up here.
	s.handleReplayRejectedGens(kind, sessionID, agentIDs, taskID, nil)
}

// handleReplayRejectedGens is the internal form the KAP client calls with the
// rejected replay generations. Cleanup only clears entries still recorded at
// that generation; a holder that re-subscribed with a newer generation keeps its
// counts. The onWatchDropped notification fires for every rejection regardless,
// because a plugin's DropWatch releases leases by generation and must learn
// that the official side discarded the old one.
func (s *NativeService) handleReplayRejectedGens(kind, sessionID string, agentIDs []string, taskID string, droppedGens map[string]uint64) {
	sid := strings.TrimSpace(sessionID)
	if sid == "" {
		return
	}
	s.watchOpMu.Lock()
	var droppedAgents []string
	shouldNotify := false
	s.watchMu.Lock()
	switch kind {
	case "task":
		tid := strings.TrimSpace(taskID)
		aid := "main"
		if len(agentIDs) > 0 && strings.TrimSpace(agentIDs[0]) != "" {
			aid = strings.TrimSpace(agentIDs[0])
		}
		key := watchedTaskKey{sessionID: sid, agentID: aid, taskID: tid}
		curGen := uint64(0)
		if s.kap != nil {
			curGen = s.kap.TaskWatchGen(sid, aid, tid)
		}
		storedGen := s.taskWatchGens[key]
		if tid != "" && (curGen == 0 || curGen == droppedGens[aid]) && (droppedGens == nil || storedGen == droppedGens[aid] || storedGen == 0) {
			delete(s.taskWatchRefs, key)
			delete(s.taskWatchGens, key)
			s.clearReleasedTaskLocked(key)
			droppedAgents = []string{aid}
			shouldNotify = true
		}
	case "session":
		targets := agentIDs
		if len(targets) == 0 {
			targets = []string{"main"}
		}
		gens := s.agentWatchGens[sid]
		for _, rawAid := range targets {
			aid := strings.TrimSpace(rawAid)
			if aid == "" {
				continue
			}
			// Three signals must agree before counts are cleared: the replay
			// frame named this generation, the KAP client still tracks it, and
			// the recorded ref generation matches. A holder that re-subscribed
			// with a newer generation survives a stale replay rejection.
			storedGen := gens[aid]
			curGen := uint64(0)
			if s.kap != nil {
				curGen = s.kap.SessionAgentWatchGen(sid, aid)
			}
			if droppedGens[aid] != 0 {
				if storedGen != 0 && storedGen != droppedGens[aid] {
					continue
				}
				if curGen != 0 && curGen != droppedGens[aid] {
					continue
				}
			} else if curGen != 0 {
				// The generation is unknown on this path. The client still
				// tracks this agent, so the rejection may belong to an older
				// replayed subscription; the live counts stay.
				continue
			}
			droppedAgents = append(droppedAgents, aid)
			delete(gens, aid)
		}
		if len(gens) == 0 {
			delete(s.agentWatchGens, sid)
		}
		if len(droppedAgents) > 0 {
			shouldNotify = true
			if agents := s.agentWatchRefs[sid]; agents != nil {
				removedRefs := 0
				for _, aid := range droppedAgents {
					if n := agents[aid]; n > 0 {
						removedRefs += n
						delete(agents, aid)
					}
					if aid == "main" {
						delete(s.internalWatches, sid)
						delete(s.internalWatchGens, sid)
					}
				}
				if len(agents) == 0 {
					delete(s.agentWatchRefs, sid)
				}
				if removedRefs > 0 {
					if cur := s.watchRefs[sid]; cur > removedRefs {
						s.watchRefs[sid] = cur - removedRefs
					} else {
						delete(s.watchRefs, sid)
					}
				}
			} else {
				for _, aid := range droppedAgents {
					if aid == "main" {
						delete(s.internalWatches, sid)
						delete(s.internalWatchGens, sid)
					}
				}
			}
		}
	}
	cb := s.onWatchDropped
	if kind == "session" && len(droppedAgents) > 0 {
		s.clearReleasedAgentsLocked(sid, droppedAgents)
	}
	s.watchMu.Unlock()
	s.watchOpMu.Unlock()
	if shouldNotify && cb != nil {
		cb(kind, sid, droppedAgents, taskID)
	}
}

func (s *NativeService) UseHostUI(manager *HostUIManager) {
	s.mu.Lock()
	s.hostUI = manager
	s.mu.Unlock()
}

func (s *NativeService) HostUI() *HostUIManager {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.hostUI
}

func (s *NativeService) Events() *EventBus { return s.bus }

func (s *NativeService) Register(mux *http.ServeMux) {
	mux.HandleFunc("POST /enhance/v1/desktop/actions/{action}", func(w http.ResponseWriter, r *http.Request) {
		var payload json.RawMessage
		if !httpx.Decode(w, r, &payload) {
			return
		}
		action := r.PathValue("action")
		if isInteractiveExtBridgeAction(action) {
			_ = http.NewResponseController(w).SetWriteDeadline(time.Now().Add(3 * time.Minute))
		}
		value, err := s.Action(r.Context(), action, payload)
		if err != nil {
			status := 422
			code := "NATIVE_ACTION"
			var native *NativeError
			if errors.As(err, &native) {
				code = native.Code
				// Keep an upstream status the native layer already decided
				// (400-599); only a missing/impossible one becomes 409.
				status = native.Status
				if status < 400 || status > 599 {
					status = 409
				}
			}
			httpx.Fail(w, status, code, err.Error())
			return
		}
		httpx.JSON(w, 200, map[string]any{"value": value})
	})
}

func isInteractiveExtBridgeAction(action string) bool {
	switch action {
	case "extbridge.takeover", "extbridge.cert.install", "extbridge.cert.uninstall", "extbridge.sysproxy.apply", "extbridge.sysproxy.restore":
		return true
	}
	return false
}

func (s *NativeService) Action(ctx context.Context, action string, payload json.RawMessage) (any, error) {
	input := map[string]any{}
	if len(payload) > 0 && string(payload) != "null" {
		if err := json.Unmarshal(payload, &input); err != nil {
			return nil, errors.New("动作参数必须是对象")
		}
	}
	if strings.HasPrefix(action, "extbridge.") {
		return s.handleExtBridgeAction(ctx, action, input)
	}
	if strings.HasPrefix(action, "schedule.") {
		s.mu.Lock()
		scheduler := s.scheduler
		s.mu.Unlock()
		if scheduler == nil {
			return nil, errors.New("定时任务调度引擎尚未启用")
		}
		pluginOwner := stringInput(input, "pluginOwner")
		if pluginOwner == "" {
			return nil, errors.New("缺少插件身份标识")
		}
		delete(input, "pluginOwner")
		cleaned, err := json.Marshal(input)
		if err != nil {
			return nil, err
		}
		return scheduler.SchedulerAction(ctx, pluginOwner, action, cleaned)
	}
	if strings.HasPrefix(action, "planner.service.") {
		// The v2 plugin path to the local planner. It deliberately skips the old
		// addon feature flag: that flag belongs to the frozen built-in planner UI,
		// while a plugin asks for the engine itself and brings its own surface.
		s.mu.Lock()
		planner := s.planner
		s.mu.Unlock()
		if planner == nil {
			return nil, errors.New("规划模块尚未启用")
		}
		return planner.PlannerAction(ctx, strings.TrimPrefix(action, "planner.service."), payload)
	}
	// Model discovery is the official catalog, not planner state, so it answers
	// even when the built-in planner is closed and always matches what the
	// subagent pool and handoff offer.
	if action == "planner.models" {
		models, err := s.kap.Models(ctx)
		if err != nil {
			return nil, err
		}
		return map[string]any{"items": models}, nil
	}
	// Thread discovery is read-only and has no plugin-visible meaning behind the
	// frozen built-in planner, so it is answered before the feature flag is
	// consulted. It must come before the generic `planner.` branch below, which
	// would otherwise demand that flag and never reach this case.
	if action == "planner.threads" {
		s.mu.Lock()
		planner := s.planner
		s.mu.Unlock()
		if planner == nil {
			return nil, errors.New("规划模块尚未启用")
		}
		threads, err := planner.PlannerThreads(ctx)
		if err != nil {
			return nil, err
		}
		return map[string]any{"items": threads}, nil
	}
	if strings.HasPrefix(action, "planner.") {
		features, err := s.addonFeatures(ctx)
		if err != nil {
			return nil, err
		}
		if !features.Planner {
			return nil, errors.New("规划是附加功能，请先在设置中开启")
		}
		s.mu.Lock()
		planner := s.planner
		s.mu.Unlock()
		if planner == nil {
			return nil, errors.New("规划模块尚未启用")
		}
		return planner.PlannerAction(ctx, action, payload)
	}
	switch action {
	case "bootstrap":
		return s.bootstrap(ctx)
	case "features.get":
		return s.addonFeatures(ctx)
	case "features.set":
		return s.setAddonFeatures(ctx, payload)
	case "events.poll":
		after, _ := input["after"].(float64)
		wait, _ := input["waitMs"].(float64)
		if wait < 0 || wait > 10000 {
			wait = 10000
		}
		// The core is shutting down: answer immediately instead of blocking the
		// caller until its own timeout, so exit and updater restarts are quick.
		if s.ctx != nil && s.ctx.Err() != nil {
			return EventPage{Events: []Event{}, Next: int64(after)}, nil
		}
		scopes := []string{}
		rawScopes, _ := input["scopes"].([]any)
		for _, value := range rawScopes {
			if scope, ok := value.(string); ok && len(scope) <= 200 {
				scopes = append(scopes, scope)
			}
		}
		return s.bus.Poll(ctx, int64(after), scopes, time.Duration(wait)*time.Millisecond), nil
	case "session.view":
		return s.sessionView(ctx, stringInput(input, "id"))
	case "sessions.list":
		// A plugin-visible list that carries only session metadata. bootstrap also
		// returns models, planner threads and recovery settings, which a plugin with
		// sessions:read must not receive.
		sessions, err := s.kap.Sessions(ctx)
		if err != nil {
			return nil, err
		}
		return map[string]any{"items": s.projectSessionList(sessions), "total": len(sessions)}, nil
	case "sessions.view":
		return s.sessionView(ctx, stringInput(input, "id"))
	case "sessions.diff":
		return s.sessionDiff(ctx, stringInput(input, "id"))
	case "sessions.watch":
		id := stringInput(input, "id")
		agentIDs := stringSliceInput(input, "agentIds")
		if len(agentIDs) == 0 {
			agentIDs = stringSliceInput(input, "agent_ids")
		}
		if err := s.WatchSessionAgents(id, agentIDs); err != nil {
			return nil, err
		}
		res := map[string]any{"watching": true, "sessionId": id}
		if len(agentIDs) > 0 {
			res["agentIds"] = agentIDs
		}
		return res, nil
	case "sessions.unwatch":
		id := stringInput(input, "id")
		agentIDs := stringSliceInput(input, "agentIds")
		if len(agentIDs) == 0 {
			agentIDs = stringSliceInput(input, "agent_ids")
		}
		s.UnwatchSessionAgents(id, agentIDs)
		return map[string]any{"watching": false, "sessionId": id}, nil
	case "sessions.history":
		return s.sessionHistory(ctx, input)
	case "sessions.contextMedia":
		return s.sessionContextMedia(ctx, input)
	case "sessions.mediaImage":
		return s.sessionMediaImage(ctx, input)
	case "sessions.prompts":
		return s.kap.Prompts(ctx, stringInput(input, "id"))
	case "sessions.wait":
		timeoutMS := intInput(input, "timeoutMs", -1)
		if timeoutMS < 0 {
			timeoutMS = intInput(input, "timeout_ms", 15000)
		}
		return s.kap.WaitSession(ctx, stringInput(input, "id"), timeoutMS)
	case "sessions.continue":
		return s.continueSession(ctx, input)
	case "sessions.compact":
		return s.manualCompactSession(ctx, input)
	case "tools.list":
		sid := stringInput(input, "sessionId")
		if sid == "" {
			sid = stringInput(input, "session_id")
		}
		return s.kap.Tools(ctx, sid)
	case "mcp.servers":
		return s.kap.MCPServers(ctx, stringInput(input, "cwd"))
	case "mcp.test":
		return s.kap.TestMCPServer(ctx, stringInput(input, "name"), stringInput(input, "cwd"))
	case "tasks.list":
		return s.sessionTasks(ctx, stringInput(input, "id"), stringInput(input, "status"))
	case "tasks.watch":
		id := stringInput(input, "id")
		agentID := stringInput(input, "agentId")
		if agentID == "" {
			agentID = stringInput(input, "agent_id")
		}
		taskID := stringInput(input, "taskId")
		if taskID == "" {
			taskID = stringInput(input, "task_id")
		}
		var sinceOffset, tailBytes *int64
		if v := intInput(input, "sinceOffset", -1); v >= 0 {
			vv := int64(v)
			sinceOffset = &vv
		} else if v := intInput(input, "since_offset", -1); v >= 0 {
			vv := int64(v)
			sinceOffset = &vv
		}
		if v := intInput(input, "tailBytes", -1); v > 0 {
			vv := int64(v)
			tailBytes = &vv
		} else if v := intInput(input, "tail_bytes", -1); v > 0 {
			vv := int64(v)
			tailBytes = &vv
		}
		task, err := s.WatchTask(ctx, id, agentID, taskID, sinceOffset, tailBytes)
		if err != nil {
			return nil, err
		}
		if agentID == "" {
			agentID = "main"
		}
		res := map[string]any{"watching": true, "sessionId": id, "agentId": agentID, "taskId": taskID}
		if task != nil {
			res["task"] = task
		}
		return res, nil
	case "tasks.unwatch":
		id := stringInput(input, "id")
		agentID := stringInput(input, "agentId")
		if agentID == "" {
			agentID = stringInput(input, "agent_id")
		}
		taskID := stringInput(input, "taskId")
		if taskID == "" {
			taskID = stringInput(input, "task_id")
		}
		s.UnwatchTask(id, agentID, taskID)
		if agentID == "" {
			agentID = "main"
		}
		return map[string]any{"watching": false, "sessionId": id, "agentId": agentID, "taskId": taskID}, nil
	case "tasks.stop":
		agentID := stringInput(input, "agentId")
		if agentID == "" {
			agentID = stringInput(input, "agent_id")
		}
		taskID := stringInput(input, "taskId")
		if taskID == "" {
			taskID = stringInput(input, "task_id")
		}
		return s.stopSessionTask(ctx, stringInput(input, "id"), agentID, taskID)
	case "models.list":
		models, err := s.editableModels(ctx)
		if err != nil {
			return nil, err
		}
		return map[string]any{"items": models, "total": len(models)}, nil
	case "sessions.create":
		if effort := stringInput(input, "thinking"); effort != "" {
			if err := s.checkSessionModel(ctx, stringInput(input, "model"), effort); err != nil {
				return nil, sessionEffortNotSent(err.Error())
			}
		}
		return s.createSession(ctx, input)
	case "sessions.send":
		if effort := stringInput(input, "thinking"); effort != "" {
			model := stringInput(input, "model")
			if err := s.checkSessionModel(ctx, model, effort); err != nil {
				return nil, sessionEffortNotSent(err.Error())
			}
			if err := s.confirmSessionEffort(ctx, stringInput(input, "id"), model, effort); err != nil {
				return nil, sessionEffortNotSent("无法确认所选模型和思考程度")
			}
		}
		value, err := s.sendPrompt(ctx, input)
		res := map[string]any{"sessionId": stringInput(input, "id")}
		if ids, ok := value.(map[string]any); ok && err == nil {
			for key, id := range ids {
				res[key] = id
			}
		}
		return res, err
	case "session.watch":
		id := stringInput(input, "id")
		// The read and the subscribe fail for different reasons and must not be
		// conflated: a transient official WebSocket drop makes the subscribe fail
		// while the history was already read. Returning the error alone throws
		// that history away and leaves the pane with nothing to show.
		view, err := s.sessionView(ctx, id)
		if err != nil {
			return nil, err
		}
		if watchErr := s.WatchSession(id); watchErr != nil {
			// No reference is held here: WatchSession rolls its own count back on
			// a failed first subscribe, so the caller must not unwatch.
			return map[string]any{"watching": false, "view": view, "watchError": watchErr.Error()}, nil
		}
		return map[string]any{"watching": true, "view": view}, nil
	case "session.unwatch":
		id := stringInput(input, "id")
		s.UnwatchSession(id)
		return map[string]any{"watching": false}, nil
	case "session.create":
		return s.createSession(ctx, input)
	case "session.send":
		return s.sendSessionPrompt(ctx, input)
	case "session.abort":
		id := stringInput(input, "id")
		if id == "" {
			return nil, errors.New("缺少会话 ID")
		}
		s.touchSession(id)
		raw, err := s.kap.Request(ctx, http.MethodPost, "/sessions/"+id+":abort", map[string]any{})
		return rawAsAny(raw), err
	case "session.reply":
		return s.reply(ctx, input)
	case "handoff":
		return s.handoff(ctx, input)
	case "config.get":
		raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
		if err != nil {
			return nil, err
		}
		return visibleConfig(raw)
	case "config.save":
		var wrapper struct {
			Patch json.RawMessage `json:"patch"`
		}
		if err := json.Unmarshal(payload, &wrapper); err != nil {
			return nil, errors.New("需要非空配置补丁")
		}
		// expectedDefaultModel rides outside the patch: it names the default
		// model the caller saw when it built its edit, so a concurrent writer
		// that moved or cleared the default turns this save into a conflict
		// instead of a silent overwrite.
		var concurrency struct {
			ExpectedDefaultModel *string `json:"expectedDefaultModel"`
		}
		if err := json.Unmarshal(payload, &concurrency); err != nil {
			return nil, errors.New("需要非空配置补丁")
		}
		var patch map[string]any
		if err := json.Unmarshal(wrapper.Patch, &patch); err != nil || len(patch) == 0 {
			return nil, errors.New("需要非空配置补丁")
		}
		s.configSaveMu.Lock()
		defer s.configSaveMu.Unlock()
		if concurrency.ExpectedDefaultModel != nil {
			current, err := s.currentDefaultModel(ctx, patch)
			if err != nil {
				return nil, err
			}
			if current != *concurrency.ExpectedDefaultModel {
				return nil, &NativeError{
					Code:    "CONFIG_CONFLICT",
					Message: "默认模型已被并发修改（当前 " + modelOrNone(current) + "，期望 " + modelOrNone(*concurrency.ExpectedDefaultModel) + "），已拒绝覆写；请重新读取配置后再保存",
					Status:  http.StatusConflict,
				}
			}
		}
		raw, err := s.kap.Request(ctx, http.MethodPost, "/config", wrapper.Patch)
		if err != nil {
			return nil, err
		}
		s.invalidateOfficialConfigCache()
		if rawJSON(raw) == nil {
			return nil, nil
		}
		return visibleConfig(raw)
	case "providers.updateModel":
		return s.updateProviderModel(ctx, input)
	case "providers.updateModels":
		return s.updateProviderModels(ctx, input)
	case "providers.saveOfficialForm":
		return s.saveOfficialProviderForm(ctx, input)
	case "providers.modelSuggestion":
		return s.providerModelSuggestion(ctx, input)
	case "providers.catalogStatus":
		return s.providerCatalogStatus(ctx, input)
	case "providers.catalogRefresh":
		return s.providerCatalogRefresh(ctx, input)
	case "providers.resolveModelPreview":
		return s.providerResolveModelPreview(ctx, input)
	case "providers.discoverModels":
		return s.providerDiscoverModels(ctx, input)
	case "agents.pool.get":
		return s.agentsPoolGet(ctx)
	case "agents.pool.set":
		return s.agentsPoolSet(ctx, input)
	case "agents.rules.get":
		return s.agentsRulesGet(ctx)
	case "agents.rules.set":
		return s.agentsRulesSet(ctx, input)
	case "managed.usage":
		raw, err := s.kap.Request(ctx, http.MethodGet, "/oauth/usage", nil)
		return rawAsAny(raw), err
	case "attach.status":
		return s.attachStatus(ctx), nil
	case "diagnostics.get":
		return s.diagnosticsStatus(), nil
	case "update.status", "update.check", "update.apply", "update.autoCheck":
		s.mu.Lock()
		manager := s.updater
		s.mu.Unlock()
		if manager == nil {
			return nil, errors.New("核心更新服务尚未启用")
		}
		switch action {
		case "update.check":
			return manager.Check(ctx)
		case "update.apply":
			return manager.StartApply(ctx)
		case "update.autoCheck":
			enabled, ok := input["enabled"].(bool)
			if !ok {
				return nil, errors.New("缺少 enabled 开关参数")
			}
			return manager.SetAutoCheck(enabled)
		default:
			return manager.Status(), nil
		}
	case "hostui.status", "hostui.check", "hostui.apply", "hostui.reset":
		manager := s.HostUI()
		if manager == nil {
			return nil, errors.New("宿主 UI 热更新服务尚未启用")
		}
		switch action {
		case "hostui.check":
			return manager.Check(ctx)
		case "hostui.apply":
			return manager.Apply(ctx)
		case "hostui.reset":
			return manager.Reset(ctx)
		default:
			return manager.Status(), nil
		}
	case "contracts.status":
		return s.ContractStatus(ctx), nil
	case "contracts.report":
		return s.reportContracts(payload)
	case "attach.enable":
		return s.enableAttach(ctx, input)
	case "attach.disable":
		return s.disableAttach()
	case "attach.reopen":
		return reopenHost(ctx, s)
	case "cache.summary":
		return s.cacheSummary(ctx, time.Now().UTC())
	case "cache.sessions":
		return s.cacheSessions(ctx, time.Now().UTC(), parseCacheLimit(input))
	case "cache.history":
		return s.cacheHistory(ctx, time.Now().UTC(), stringInput(input, "range"))
	case "cache.retention":
		return s.cacheRetention(ctx, time.Now().UTC())
	case "cache.receipts":
		return s.cacheReceipts(ctx, parseCacheLimit(input))
	case "cache.turns":
		before := time.Time{}
		if value := stringInput(input, "before"); value != "" {
			if parsed, err := time.Parse(time.RFC3339Nano, value); err == nil {
				before = parsed
			}
		}
		return s.cacheTurns(ctx, time.Now().UTC(), stringInput(input, "id"), parseCacheLimit(input), before)
	case "quota.balances":
		refresh, _ := input["refresh"].(bool)
		return s.quota.balances(ctx, refresh)
	case "automation.holds":
		return s.sessionHolds(ctx)
	case "automation.hold.set":
		if s.isSafe() {
			return nil, &NativeError{Code: "SAFE_MODE", Status: http.StatusForbidden, Message: "安全模式下不能变更会话接管状态"}
		}
		return s.setSessionHold(ctx, input)
	case "automation.get":
		return s.automationSettings(ctx)
	case "automation.set":
		return s.saveAutomationSettings(ctx, payload)
	case "keepalive.session.get":
		return s.sessionKeepAliveView(ctx, stringInput(input, "id"), time.Now().UTC())
	case "keepalive.session.set":
		return s.setSessionKeepAlive(ctx, input)
	case "keepalive.list":
		return s.listSessionKeepAlives(ctx, time.Now().UTC())
	case "recovery.get":
		force, _ := input["force"].(bool)
		return s.recoveryView(ctx, force)
	case "recovery.set":
		return s.setRecovery(ctx, payload)
	case "recovery.watch":
		return s.watchRecovery(ctx, input)
	case "recovery.unwatch":
		return s.unwatchRecovery(ctx, input)
	case "recovery.check":
		return s.recoveryCheck(ctx)
	case "accounts.list":
		return s.accountsList(ctx, input)
	case "accounts.saveCurrent":
		return s.accountsSaveCurrent(ctx, input)
	case "accounts.beginAdd":
		return s.accountsBeginAdd(ctx, input)
	case "accounts.completeAdd":
		return s.accountsCompleteAdd(ctx, input)
	case "accounts.rename":
		return s.accountsRename(ctx, input)
	case "accounts.delete":
		return s.accountsDelete(ctx, input)
	case "accounts.refreshQuotas":
		return s.accountsRefreshQuotas(ctx, "")
	case "accounts.switchPreflight":
		return s.accountsSwitchPreflight(ctx, input)
	case "accounts.switch":
		return s.accountsSwitch(ctx, input)
	case "accounts.cancelPending":
		return s.accountsCancelPending(), nil
	case "accounts.resetVault":
		return s.accountsResetVault(ctx, input)
	default:
		return nil, fmt.Errorf("未知或未经允许的宿主动作：%s", action)
	}
}

func rawAsAny(raw json.RawMessage) any {
	var value any
	if json.Unmarshal(raw, &value) != nil {
		return nil
	}
	return value
}

func rawJSON(raw json.RawMessage) any {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || !json.Valid(trimmed) {
		return nil
	}
	return json.RawMessage(trimmed)
}

func stringInput(input map[string]any, key string) string {
	value, _ := input[key].(string)
	return strings.TrimSpace(value)
}

func stringSliceInput(input map[string]any, key string) []string {
	raw, ok := input[key].([]any)
	if !ok || len(raw) == 0 {
		return nil
	}
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		if text, ok := item.(string); ok {
			if trimmed := strings.TrimSpace(text); trimmed != "" {
				out = append(out, trimmed)
			}
		}
	}
	return out
}

func (s *NativeService) plannerWorkspace(ctx context.Context, id string) (string, error) {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/sessions/"+id, nil)
	if err != nil {
		return "", err
	}
	session, err := mapNativeSession(raw)
	if err != nil {
		return "", err
	}
	if session.CWD == "" {
		return s.cwd, nil
	}
	return session.CWD, nil
}

func (s *NativeService) bootstrap(ctx context.Context) (map[string]any, error) {
	sessions, err := s.kap.Sessions(ctx)
	if err != nil {
		return nil, err
	}
	models, err := s.kap.Models(ctx)
	if err != nil {
		return nil, err
	}
	features, err := s.addonFeatures(ctx)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	planner := s.planner
	s.mu.Unlock()
	threads := any([]any{})
	if planner != nil && features.Planner {
		threads, err = planner.PlannerThreads(ctx)
		if err != nil {
			return nil, err
		}
	}
	recovery, err := s.automationSettings(ctx)
	if err != nil {
		return nil, err
	}
	// models is the single catalog every picker reads: the official list, whose
	// keys are provider-qualified and match secondary_model.
	return map[string]any{"cwd": s.cwd, "models": models, "nativeModels": models, "threads": threads, "sessions": sessions, "recovery": recovery.Recovery, "features": features}, nil
}

const sessionViewTurnLimit = 50

func (s *NativeService) nativeTurns(ctx context.Context, id string, count int) ([]NativeTurn, error) {
	raw, err := s.kap.Request(ctx, http.MethodGet, fmt.Sprintf("/sessions/%s/agents/main/turns?page_size=%d", url.PathEscape(id), count), nil)
	if err != nil {
		return nil, err
	}
	page, err := decodeNative[struct {
		Turns []NativeTurn `json:"turns"`
	}](raw, "会话轮次")
	return page.Turns, err
}

// sessionHistory reads one page of an agent's turns with the official ordinal
// cursor. Unlike sessionView it is not capped at the newest 50 turns and does not
// fill the live cache: history is read-only paging, and mixing it into the cache
// would make the next event frame replace the newest page with an older one.
func (s *NativeService) sessionHistory(ctx context.Context, input map[string]any) (any, error) {
	id := stringInput(input, "id")
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	agent := stringInput(input, "agentId")
	if agent == "" {
		agent = "main"
	}
	size := intInput(input, "size", 50)
	if size < 1 {
		size = 1
	}
	if size > 100 {
		size = 100
	}
	query := fmt.Sprintf("/sessions/%s/agents/%s/turns?page_size=%d", url.PathEscape(id), url.PathEscape(agent), size)
	before := intInput(input, "before", 0)
	if before > 0 {
		query += fmt.Sprintf("&before_ordinal=%d", before)
	}
	raw, err := s.kap.Request(ctx, http.MethodGet, query, nil)
	if err != nil {
		return nil, err
	}
	page, err := decodeNative[struct {
		Turns   []NativeTurn `json:"turns"`
		HasMore bool         `json:"has_more"`
	}](raw, "会话历史")
	if err != nil {
		return nil, err
	}
	origins := s.loadSessionTurnOrigins(id, page.Turns)
	messages := []NativeMessage{}
	for _, turn := range page.Turns {
		origin := origins[turn.TurnID]
		turnMsgs := turnMessages(turn)
		for i := range turnMsgs {
			turnMsgs[i].Origin = origin
		}
		messages = append(messages, turnMsgs...)
		if turn.Error != nil {
			messages = append(messages, NativeMessage{ID: turn.TurnID + "-error", TurnID: turn.TurnID, Role: "error", Text: turn.Error.Message, ErrorCode: turn.Error.Code, Origin: origin})
		}
	}
	var nextBefore *int64
	for _, turn := range page.Turns {
		if turn.Ordinal == nil {
			continue
		}
		if nextBefore == nil || *turn.Ordinal < *nextBefore {
			value := *turn.Ordinal
			nextBefore = &value
		}
	}
	return map[string]any{
		"sessionId":  id,
		"agentId":    agent,
		"messages":   messages,
		"approvals":  turnApprovals(page.Turns),
		"hasMore":    page.HasMore,
		"nextBefore": nextBefore,
		"pageSize":   size,
	}, nil
}

func intInput(input map[string]any, key string, fallback int) int {
	switch value := input[key].(type) {
	case float64:
		return int(value)
	case int:
		return value
	}
	return fallback
}

const (
	maxOpenSessionIDLength   = 160
	sessionOpenVerifyTimeout = 4 * time.Second
)

func validateSessionOpenID(id string) error {
	if id == "" || len(id) > maxOpenSessionIDLength || !utf8.ValidString(id) || strings.TrimSpace(id) != id {
		return &NativeError{Status: http.StatusBadRequest, Code: "SESSION_ID_INVALID", Message: "会话 ID 格式无效"}
	}
	if id == "." || strings.Contains(id, "..") {
		return &NativeError{Status: http.StatusBadRequest, Code: "SESSION_ID_INVALID", Message: "会话 ID 格式无效"}
	}
	for _, r := range id {
		if r == utf8.RuneError || unicode.IsControl(r) || unicode.IsSpace(r) || r == '/' || r == '\\' || r == '?' || r == '#' {
			return &NativeError{Status: http.StatusBadRequest, Code: "SESSION_ID_INVALID", Message: "会话 ID 格式无效"}
		}
	}
	return nil
}

// sanitizeSessionOpenError maps upstream, transport, and context errors at the
// sessions.open boundary to fixed safe messages without echoing upstream text,
// URLs, local paths, or underlying causes.
func sanitizeSessionOpenError(ctx context.Context, err error) *NativeError {
	if errors.Is(err, context.Canceled) || (ctx != nil && errors.Is(ctx.Err(), context.Canceled)) {
		return &NativeError{Status: 499, Code: "SESSION_OPEN_CANCELLED", Message: "打开会话已取消"}
	}
	if errors.Is(err, context.DeadlineExceeded) || (ctx != nil && errors.Is(ctx.Err(), context.DeadlineExceeded)) {
		return &NativeError{Status: http.StatusGatewayTimeout, Code: "NATIVE_TIMEOUT", Message: "校验目标会话超时，请稍后重试"}
	}
	var nativeErr *NativeError
	if errors.As(err, &nativeErr) && nativeErr != nil {
		code := strings.TrimSpace(nativeErr.Code)
		status := nativeErr.Status
		switch {
		case status == http.StatusBadRequest || code == "SESSION_ID_INVALID":
			return &NativeError{Status: http.StatusBadRequest, Code: "SESSION_ID_INVALID", Message: "会话 ID 格式无效"}
		case status == http.StatusUnauthorized:
			return &NativeError{Status: http.StatusUnauthorized, Code: "NATIVE_UNAUTHORIZED", Message: "官方会话服务拒绝了当前访问凭据，请重新打开客户端"}
		case status == http.StatusForbidden:
			return &NativeError{Status: http.StatusForbidden, Code: "SESSION_OPEN_FORBIDDEN", Message: "无权访问目标会话"}
		case status == http.StatusNotFound:
			return &NativeError{Status: http.StatusNotFound, Code: "SESSION_NOT_FOUND", Message: "目标会话不存在或不可访问"}
		case status == http.StatusRequestTimeout || status == http.StatusGatewayTimeout || code == "NATIVE_TIMEOUT":
			return &NativeError{Status: http.StatusGatewayTimeout, Code: "NATIVE_TIMEOUT", Message: "校验目标会话超时，请稍后重试"}
		case status == http.StatusConflict || (code == "NATIVE_ERROR" && (status < 400 || status > 599)):
			return &NativeError{Status: http.StatusConflict, Code: "NATIVE_ERROR", Message: "目标会话当前不可打开，请稍后重试"}
		case status == http.StatusTooManyRequests:
			return &NativeError{Status: http.StatusTooManyRequests, Code: "SESSION_OPEN_RATE_LIMITED", Message: "请求过于频繁，请稍后重试"}
		case status == http.StatusServiceUnavailable:
			return &NativeError{Status: http.StatusServiceUnavailable, Code: "NATIVE_UNAVAILABLE", Message: "官方会话服务尚未就绪"}
		case code == "NATIVE_REDIRECT":
			return &NativeError{Status: http.StatusBadGateway, Code: "NATIVE_REDIRECT", Message: "官方会话服务返回异常响应"}
		case code == "SESSION_RESPONSE_INVALID":
			return &NativeError{Status: http.StatusBadGateway, Code: "SESSION_RESPONSE_INVALID", Message: "官方会话响应格式无效"}
		case code == "SESSION_ID_MISMATCH":
			return &NativeError{Status: http.StatusBadGateway, Code: "SESSION_ID_MISMATCH", Message: "官方返回的会话标识与请求不一致"}
		case status >= 500 && status <= 599:
			return &NativeError{Status: status, Code: "NATIVE_UNAVAILABLE", Message: "目标会话暂时不可用，请稍后重试"}
		case status >= 400 && status <= 499:
			return &NativeError{Status: status, Code: "SESSION_OPEN_FAILED", Message: "无法打开目标会话"}
		default:
			return &NativeError{Status: http.StatusBadGateway, Code: "NATIVE_UNAVAILABLE", Message: "无法核验目标会话，请确认官方客户端已连接"}
		}
	}
	return &NativeError{Status: http.StatusBadGateway, Code: "NATIVE_UNAVAILABLE", Message: "无法核验目标会话，请确认官方客户端已连接"}
}

type sessionOpenLookup struct {
	done        chan struct{}
	base, token string
	err         error
}

// endpoint may wait for the KAP lock or filesystem. Share a single outstanding
// lookup, even if all callers time out. Only the caller can issue the GET.
func (s *NativeService) sessionOpenEndpoint(ctx context.Context) (string, string, error) {
	s.openEndpointMu.Lock()
	lookup := s.openEndpoint
	if lookup == nil {
		lookup = &sessionOpenLookup{done: make(chan struct{}, 1)}
		s.openEndpoint = lookup
		go func() {
			lookup.base, lookup.token, lookup.err = s.kap.endpoint()
			s.openEndpointMu.Lock()
			s.openEndpoint = nil
			close(lookup.done) // Publish to all waiters without requiring a receiver.
			s.openEndpointMu.Unlock()
		}()
	}
	s.openEndpointMu.Unlock()
	select {
	case <-ctx.Done():
		return "", "", ctx.Err()
	case <-lookup.done:
		return lookup.base, lookup.token, lookup.err
	}
}

// VerifySessionForOpen checks that the target session exists and is readable
// via a single metadata GET request with a bounded interactive timeout and no
// retries, without fetching turns or goal, updating the view cache, taking
// view-merge locks, or waking automation.
func (s *NativeService) VerifySessionForOpen(ctx context.Context, id string) error {
	if err := validateSessionOpenID(id); err != nil {
		return err
	}
	if s == nil || s.kap == nil {
		return &NativeError{Status: http.StatusServiceUnavailable, Code: "NATIVE_UNAVAILABLE", Message: "官方会话服务尚未就绪"}
	}
	if ctx == nil {
		ctx = context.Background()
	}
	verifyCtx, cancel := context.WithTimeout(ctx, sessionOpenVerifyTimeout)
	defer cancel()
	if err := verifyCtx.Err(); err != nil {
		return sanitizeSessionOpenError(verifyCtx, err)
	}
	base, token, err := s.sessionOpenEndpoint(verifyCtx)
	if err != nil {
		return sanitizeSessionOpenError(verifyCtx, err)
	}
	if err := verifyCtx.Err(); err != nil {
		return sanitizeSessionOpenError(verifyCtx, err)
	}
	// Bypass both Request's retry loop and the shared transport's GET replay.
	raw, err := s.kap.sendSessionOpen(verifyCtx, base, token, "/sessions/"+url.PathEscape(id))
	if err != nil {
		return sanitizeSessionOpenError(verifyCtx, err)
	}
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return &NativeError{Status: http.StatusBadGateway, Code: "SESSION_RESPONSE_INVALID", Message: "官方会话响应为空或无效"}
	}
	session, err := decodeNativeSession(raw)
	if err != nil {
		return &NativeError{Status: http.StatusBadGateway, Code: "SESSION_RESPONSE_INVALID", Message: "官方会话响应格式无效"}
	}
	if session.ID == "" || session.ID != id {
		return &NativeError{Status: http.StatusBadGateway, Code: "SESSION_ID_MISMATCH", Message: "官方返回的会话标识与请求不一致"}
	}
	if err := verifyCtx.Err(); err != nil {
		return sanitizeSessionOpenError(verifyCtx, err)
	}
	return nil
}

// Desktop 1.8 sends a main-agent goal event even when there is no goal.
// JSON.stringify omits its undefined payload. Accept only that exact wire
// envelope, never a missing event, a partial envelope or an unfamiliar payload.
func isDesktopEmptyGoalFrame(frame NativeFrame) bool {
	if frame.epoch == 0 || frame.Type != "goal" || frame.AgentID != "main" || frame.SessionID == "" || len(frame.Goal) != 0 {
		return false
	}
	if _, err := time.Parse(time.RFC3339Nano, frame.EventCreatedAt); err != nil {
		return false
	}
	var fields map[string]string
	return json.Unmarshal(frame.Raw, &fields) == nil && len(fields) == 4 &&
		fields["type"] == "goal" && fields["agent_id"] == "main" &&
		fields["session_id"] == frame.SessionID && fields["event_created_at"] == frame.EventCreatedAt
}

func normalizeGoalRaw(raw json.RawMessage) json.RawMessage {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || string(trimmed) == "null" {
		return nil
	}
	return append(json.RawMessage(nil), trimmed...)
}

func cloneGoalRaw(raw json.RawMessage) json.RawMessage {
	if len(raw) == 0 {
		return nil
	}
	return append(json.RawMessage(nil), raw...)
}

func isGoalEndpointNotFound(err error) bool {
	var native *NativeError
	return errors.As(err, &native) && native.Status == http.StatusNotFound
}

func (s *NativeService) hasCurrentLiveGoalEpoch(goalEpoch uint64) bool {
	if s == nil || s.kap == nil || goalEpoch == 0 {
		return false
	}
	epoch := s.kap.connectionEpoch()
	return epoch != 0 && goalEpoch == epoch
}

func (s *NativeService) hasCurrentLiveGoal(cache cachedSession, keepLive bool) bool {
	// A transient HTTP failure masks goalKnown but does not invalidate a
	// confirmed stream. Only a later 404 may use that stream again.
	return keepLive && s.hasCurrentLiveGoalEpoch(cache.goalEpoch) && s.kap.watchActive("session", cache.session.ID, "main", "")
}

// Take the goal and accompanying queue/turn state under the same watch guard.
func (s *NativeService) liveGoalSession(id string) (cachedSession, bool) {
	if s == nil || s.kap == nil || id == "" {
		return cachedSession{}, false
	}
	s.watchMu.Lock()
	s.mu.Lock()
	defer s.mu.Unlock()
	defer s.watchMu.Unlock()
	epoch := s.kap.connectionEpoch()
	if epoch == 0 || !s.mainAgentHeldLocked(id) {
		return cachedSession{}, false
	}
	cached, ok := s.cache[id]
	if !ok || cached.goalEpoch != epoch || !s.kap.watchActive("session", id, "main", "") {
		return cachedSession{}, false
	}
	return cached, true
}

func (s *NativeService) liveGoalForSession(id string) (json.RawMessage, uint64, bool) {
	cached, ok := s.liveGoalSession(id)
	return cloneGoalRaw(cached.goal), cached.goalEpoch, ok
}

func (s *NativeService) mergeLoadedGoal(dst *cachedSession, prev, loaded cachedSession, keepLive, preferPrevLive bool) {
	switch {
	case loaded.goalEndpointMissing || !loaded.goalKnown:
		if s.hasCurrentLiveGoal(prev, keepLive) {
			dst.goal = cloneGoalRaw(prev.goal)
			dst.goalKnown = loaded.goalEndpointMissing
			dst.goalEpoch = prev.goalEpoch
		} else {
			dst.goal = nil
			dst.goalKnown = false
			dst.goalEpoch = 0
		}
	case loaded.goalKnown && loaded.goalEpoch == 0:
		if preferPrevLive && s.hasCurrentLiveGoal(prev, keepLive) {
			dst.goal = cloneGoalRaw(prev.goal)
			dst.goalKnown = true
			dst.goalEpoch = prev.goalEpoch
		} else {
			dst.goal = cloneGoalRaw(loaded.goal)
			dst.goalKnown = true
			dst.goalEpoch = 0
		}
	default:
		dst.goal = nil
		dst.goalKnown = false
		dst.goalEpoch = 0
	}
	dst.goalEndpointMissing = false
}

func (s *NativeService) readSession(ctx context.Context, id string) (cachedSession, error) {
	reqCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	var (
		session             NativeSession
		sessionErr          error
		turns               []NativeTurn
		turnsErr            error
		goal                json.RawMessage
		goalKnown           bool
		goalEpoch           uint64
		goalEndpointMissing bool
		wg                  sync.WaitGroup
	)
	wg.Add(3)
	go func() {
		defer wg.Done()
		raw, err := s.kap.Request(reqCtx, http.MethodGet, "/sessions/"+id, nil)
		if err != nil {
			sessionErr = err
			cancel()
			return
		}
		session, sessionErr = decodeNativeSession(raw)
		if sessionErr != nil {
			cancel()
		}
	}()
	go func() {
		defer wg.Done()
		turns, turnsErr = s.nativeTurns(reqCtx, id, sessionViewTurnLimit)
		if turnsErr != nil {
			cancel()
		}
	}()
	go func() {
		defer wg.Done()
		raw, goalErr := s.kap.Request(reqCtx, http.MethodGet, "/sessions/"+id+"/goal", nil)
		if goalErr == nil {
			goalKnown = len(bytes.TrimSpace(raw)) > 0
			goal = normalizeGoalRaw(raw)
			return
		}
		if isGoalEndpointNotFound(goalErr) {
			goalEndpointMissing = true
		}
	}()
	wg.Wait()
	if sessionErr != nil {
		return cachedSession{}, sessionErr
	}
	if turnsErr != nil {
		return cachedSession{}, turnsErr
	}
	if goalEndpointMissing {
		if liveGoal, liveEpoch, ok := s.liveGoalForSession(id); ok {
			goal = liveGoal
			goalKnown = true
			goalEpoch = liveEpoch
		}
	}
	compactCachedTurns(turns)
	origins := s.loadSessionTurnOrigins(id, turns)
	loaded := cachedSession{
		session:             session,
		turns:               turns,
		turnsKnown:          true,
		turnOrigins:         origins,
		turnOriginsVersion:  s.turnOriginVersion.Load(),
		goal:                goal,
		goalKnown:           goalKnown,
		goalEpoch:           goalEpoch,
		goalEndpointMissing: goalEndpointMissing,
	}
	reduceSessionState(&loaded)
	return loaded, nil
}

func sessionActivityTime(session NativeSession, fallback time.Time) time.Time {
	if updated, err := time.Parse(time.RFC3339Nano, session.UpdatedAt); err == nil {
		return updated
	}
	return fallback
}

func (s *NativeService) mergeColdSession(loaded *cachedSession, prev cachedSession, keepLive bool) {
	loaded.lastAccess = prev.lastAccess
	loaded.lastActivity = prev.lastActivity
	loaded.interactionRevision = prev.interactionRevision
	loaded.turnsRevision = prev.turnsRevision
	if len(prev.turns) > 0 && !prev.ignoreTurnActivity {
		last := prev.turns[len(prev.turns)-1]
		if len(loaded.turns) == 0 && prev.liveForeground == "idle" && terminalTurn(last) && loaded.session.UpdatedAt == prev.session.UpdatedAt {
			loaded.turns = prev.turns
			loaded.renderedTurns = prev.renderedTurns
		} else if i := len(loaded.turns) - 1; i >= 0 && loaded.turns[i].TurnID == last.TurnID && terminalTurn(last) && !terminalTurn(loaded.turns[i]) {
			loaded.turns = slices.Clone(loaded.turns)
			loaded.turns[i] = last
			invalidateRenderedTurn(loaded, last.TurnID)
		}
	}
	loaded.interactions = retainEndedInteractions(prev.interactions)
	loaded.todos, loaded.notices = prev.todos, prev.notices
	if prev.liveEpoch != 0 && s.kap.connectionEpoch() == prev.liveEpoch {
		loaded.liveEpoch = prev.liveEpoch
		loaded.queuedInput = keepLive && prev.queuedInput
		loaded.tasks, loaded.tasksKnown = prev.tasks, prev.tasksKnown
		loaded.subagentTurns = prev.subagentTurns
	}
	if keepLive {
		if loaded.session.PendingInteraction != "none" {
			loaded.interactions = prev.interactions
		}
		loaded.liveInteractionsCurrent = prev.liveInteractionsCurrent &&
			(loaded.session.PendingInteraction == "none" || hasActiveLiveInteractions(prev.interactions))
		if prev.agent != nil && loaded.liveEpoch != 0 {
			agent := *prev.agent
			if loaded.session.Model != "" {
				agent.Model = loaded.session.Model
			}
			agent.Status = ""
			loaded.agent = &agent
		}
	}
	s.mergeLoadedGoal(loaded, prev, *loaded, keepLive, false)
}

func (s *NativeService) projectSessionList(sessions []NativeSession) []NativeSession {
	s.mu.Lock()
	defer s.mu.Unlock()
	epoch := s.kap.connectionEpoch()
	if epoch == 0 {
		return sessions
	}
	for i, session := range sessions {
		cached := s.cache[session.ID]
		if cached.liveEpoch != epoch || cached.session.UpdatedAt != "" && cached.session.UpdatedAt != session.UpdatedAt {
			continue
		}
		cached.session = session
		cached.baseState = stateFromSession(session)
		reduceSessionState(&cached)
		sessions[i] = cached.session
	}
	return sessions
}

func (s *NativeService) recordRemovedTurnsLocked(sessionID string, turnIDs []string) {
	if sessionID == "" || len(turnIDs) == 0 {
		return
	}
	if s.removedTurns == nil {
		s.removedTurns = map[string]map[string]bool{}
	}
	set := s.removedTurns[sessionID]
	if set == nil {
		if len(s.removedTurns) >= 1024 {
			for sid := range s.removedTurns {
				if _, active := s.cache[sid]; !active && sid != sessionID {
					delete(s.removedTurns, sid)
					if len(s.removedTurns) < 1024 {
						break
					}
				}
			}
		}
		set = map[string]bool{}
		s.removedTurns[sessionID] = set
	}
	for _, tid := range turnIDs {
		if tid != "" {
			set[tid] = true
		}
	}
}

func (s *NativeService) isTurnRemovedLocked(sessionID, turnID string) bool {
	if sessionID == "" || turnID == "" || s.removedTurns == nil {
		return false
	}
	return s.removedTurns[sessionID][turnID]
}

func filterRemovedTurns(turns []NativeTurn, removed map[string]bool) []NativeTurn {
	if len(removed) == 0 || len(turns) == 0 {
		return turns
	}
	kept := make([]NativeTurn, 0, len(turns))
	for _, turn := range turns {
		if !removed[turn.TurnID] {
			kept = append(kept, turn)
		}
	}
	return kept
}

func (s *NativeService) filterRemovedTurnsLocked(sessionID string, turns []NativeTurn) []NativeTurn {
	return filterRemovedTurns(turns, s.removedTurns[sessionID])
}

func (s *NativeService) beginSessionReadLocked(id string) uint64 {
	s.nextSessionViewSeq++
	if s.sessionReads == nil {
		s.sessionReads = map[string]int{}
	}
	s.sessionReads[id]++
	return s.nextSessionViewSeq
}

func (s *NativeService) endSessionRead(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sessionReads[id] > 1 {
		s.sessionReads[id]--
		return
	}
	delete(s.sessionReads, id)
	delete(s.releasedInteractions, id)
	if _, exists := s.cache[id]; !exists {
		delete(s.sessionViewSeq, id)
	}
}

func (s *NativeService) storeSessionViewSeqLocked(id string, seq uint64) {
	if s.sessionViewSeq == nil {
		s.sessionViewSeq = map[string]uint64{}
	}
	s.sessionViewSeq[id] = seq
}

func backfillSession(session *NativeSession, loaded NativeSession) {
	session.ID = firstNonEmpty(session.ID, loaded.ID)
	session.Title = firstNonEmpty(session.Title, loaded.Title)
	session.CWD = firstNonEmpty(session.CWD, loaded.CWD)
	session.Model = firstNonEmpty(session.Model, loaded.Model)
	session.UpdatedAt = firstNonEmpty(session.UpdatedAt, loaded.UpdatedAt)
	session.ParentSessionID = firstNonEmpty(session.ParentSessionID, loaded.ParentSessionID)
	session.Archived = session.Archived || loaded.Archived
	session.ArchivedAt = firstNonEmpty(session.ArchivedAt, loaded.ArchivedAt)
	if session.Metadata == nil {
		session.Metadata = loaded.Metadata
	}
	if session.AgentConfig == nil {
		session.AgentConfig = loaded.AgentConfig
	}
	if session.Usage == nil {
		session.Usage = loaded.Usage
	}
}

func (s *NativeService) sessionView(ctx context.Context, id string) (SessionView, error) {
	if id == "" {
		return SessionView{}, errors.New("缺少会话 ID")
	}
	s.mu.Lock()
	mySeq := s.beginSessionReadLocked(id)
	start := s.cache[id]
	s.mu.Unlock()
	defer s.endSessionRead(id)
	loaded, err := s.readSession(ctx, id)
	if err != nil {
		return SessionView{}, err
	}
	populateRenderedTurns(&loaded)
	return s.sessionViewWithOrigins(s.mergeSessionView(id, mySeq, start, loaded)), nil
}

func (s *NativeService) mergeSessionView(id string, mySeq uint64, start, loaded cachedSession) cachedSession {
	now := time.Now().UTC()
	s.watchMu.Lock()
	defer s.watchMu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	previous, hasPrevious := s.cache[id]
	if s.sessionViewSeq[id] > mySeq && hasPrevious {
		if previous.goalEpoch != 0 && !s.hasCurrentLiveGoal(previous, s.mainAgentHeldLocked(id)) {
			previous.goal, previous.goalKnown, previous.goalEpoch = nil, false, 0
		}
		previous.lastAccess = now
		backfillSession(&previous.session, loaded.session)
		reduceSessionState(&previous)
		populateRenderedTurns(&previous)
		s.cache[id] = previous
		return previous
	}
	loaded.turns = s.filterRemovedTurnsLocked(id, loaded.turns)
	pruneRenderedTurns(&loaded, s.removedTurns[id])
	if s.sessionViewSeq[id] > mySeq {
		if loaded.goalEpoch != 0 && !s.hasCurrentLiveGoal(loaded, s.mainAgentHeldLocked(id)) {
			loaded.goal, loaded.goalKnown, loaded.goalEpoch = nil, false, 0
		}
		loaded.interactions = s.releasedInteractions[id]
		reduceSessionState(&loaded)
		return loaded
	}
	s.storeSessionViewSeqLocked(id, mySeq)
	held := s.mainAgentHeldLocked(id)
	disconnected := (start.liveEpoch != 0 && previous.liveEpoch == 0) || (start.goalEpoch != 0 && previous.goalEpoch == 0)
	if held && !disconnected && previous.revision != start.revision {
		backfillSession(&previous.session, loaded.session)
		if previous.baseState == nil || previous.baseState.status == "" {
			previous.baseState = loaded.baseState
		}
		s.mergeLoadedGoal(&previous, previous, loaded, held, true)
		if loaded.turnsKnown && previous.turnsRevision == start.turnsRevision {
			previous.turnsError = ""
			if !previous.turnsKnown && len(previous.turns) == 0 {
				previous.turns, previous.turnsKnown = loaded.turns, true
				previous.renderedTurns = loaded.renderedTurns
			}
		}
		previous.lastAccess = now
		reduceSessionState(&previous)
		populateRenderedTurns(&previous)
		s.cache[id] = previous
		return previous
	}
	s.mergeColdSession(&loaded, previous, held)
	if ended := s.releasedInteractions[id]; len(ended) > 0 {
		if loaded.interactions == nil {
			loaded.interactions = ended
		} else {
			loaded.interactions = maps.Clone(loaded.interactions)
			for key, item := range ended {
				if _, seen := loaded.interactions[key]; !seen {
					loaded.interactions[key] = item
				}
			}
		}
	}
	loaded.revision = previous.revision + 1
	if loaded.lastActivity.IsZero() {
		loaded.lastActivity = sessionActivityTime(loaded.session, now)
	}
	loaded.lastAccess = now
	reduceSessionState(&loaded)
	populateRenderedTurns(&loaded)
	s.cache[id] = loaded
	s.pruneSessionCacheLocked(now, nil)
	if !hasPrevious || previous.session.UpdatedAt != loaded.session.UpdatedAt || previous.session.Phase != loaded.session.Phase {
		s.wakeAutomation()
	}
	return loaded
}

// WatchSession adds one consumer of a session's official event stream. The KAP
// watch is sent only for the first consumer, and each holder must release with
// exactly one UnwatchSession: another pane, plugin or automation watching the
// same session keeps it alive.
//
// The whole transition is serialized. Two concurrent first watches would
// otherwise both see a zero count, both answer success, and the loser's rollback
// would leave a reference for a stream nobody subscribed to — a caller told it
// is watching while no frame ever arrives.
func (s *NativeService) ensureSessionCache(id string) bool {
	if id == "" {
		return false
	}
	s.mu.Lock()
	_, ok := s.cache[id]
	if !ok {
		s.cache[id] = cachedSession{session: NativeSession{ID: id}, lastAccess: time.Now().UTC()}
	}
	s.mu.Unlock()
	return !ok
}

// Never carry goal evidence between two subscriptions on the same socket.
// The first snapshot can arrive before the subscribe response.
func (s *NativeService) resetLiveGoalLocked(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if cached, ok := s.cache[id]; ok {
		if cached.goalEpoch != 0 {
			cached.goal, cached.goalKnown, cached.goalEpoch = nil, false, 0
		}
		cached.queuedInput = false
		s.cache[id] = cached
	}
}

func (s *NativeService) WatchSession(id string) error {
	return s.WatchSessionAgents(id, nil)
}

func (s *NativeService) WatchSessionAgents(id string, agentIDs []string) error {
	if id == "" {
		return errors.New("缺少会话 ID")
	}
	targets := normalizeAgentIDs(agentIDs)
	if len(targets) == 0 {
		targets = []string{"main"}
	}
	s.watchOpMu.Lock()
	defer s.watchOpMu.Unlock()
	s.watchMu.Lock()
	if s.watchRefs == nil {
		s.watchRefs = map[string]int{}
	}
	if s.agentWatchRefs == nil {
		s.agentWatchRefs = map[string]map[string]int{}
	}
	if s.agentWatchRefs[id] == nil {
		s.agentWatchRefs[id] = map[string]int{}
	}
	var addedAgents []string
	for _, aid := range targets {
		held := s.agentWatchRefs[id][aid] > 0 || (aid == "main" && s.internalWatches[id])
		if held && s.kap != nil && !s.kap.HasSessionAgentWatch(id, aid) {
			if old := s.agentWatchRefs[id][aid]; old > 0 {
				if cur := s.watchRefs[id]; cur > old {
					s.watchRefs[id] = cur - old
				} else {
					delete(s.watchRefs, id)
				}
				delete(s.agentWatchRefs[id], aid)
			}
			if aid == "main" {
				delete(s.internalWatches, id)
			}
			held = false
		}
		if !held {
			if aid == "main" {
				s.resetLiveGoalLocked(id)
			}
			addedAgents = append(addedAgents, aid)
		}
		s.agentWatchRefs[id][aid] += 1
		s.watchRefs[id] += 1
	}
	s.watchMu.Unlock()

	if len(addedAgents) == 0 {
		s.ensureSessionCache(id)
		return nil
	}
	// Seed the cache before sending subscribe so initial snapshot frames
	// (turns, task.list, agent) arriving immediately after ACK are never dropped.
	createdCache := s.ensureSessionCache(id)
	subscribeTargets := addedAgents
	if len(subscribeTargets) == 1 && subscribeTargets[0] == "main" {
		subscribeTargets = nil
	}
	if err := s.kap.WatchAgents(id, subscribeTargets); err != nil {
		s.watchMu.Lock()
		for _, aid := range targets {
			if s.agentWatchRefs[id][aid] <= 1 {
				delete(s.agentWatchRefs[id], aid)
			} else {
				s.agentWatchRefs[id][aid] -= 1
			}
			if s.watchRefs[id] <= 1 {
				delete(s.watchRefs, id)
			} else {
				s.watchRefs[id] -= 1
			}
		}
		if len(s.agentWatchRefs[id]) == 0 {
			delete(s.agentWatchRefs, id)
		}
		if createdCache {
			s.clearReleasedAgentsLocked(id, addedAgents)
		} else if !s.mainAgentHeldLocked(id) {
			s.resetLiveGoalLocked(id)
		}
		s.watchMu.Unlock()
		return err
	}
	s.watchMu.Lock()
	if s.agentWatchGens == nil {
		s.agentWatchGens = map[string]map[string]uint64{}
	}
	gens := s.agentWatchGens[id]
	if gens == nil {
		gens = map[string]uint64{}
		s.agentWatchGens[id] = gens
	}
	for _, aid := range addedAgents {
		if gen := s.kap.SessionAgentWatchGen(id, aid); gen != 0 {
			gens[aid] = gen
		} else {
			delete(gens, aid)
		}
	}
	if len(gens) == 0 {
		delete(s.agentWatchGens, id)
	}
	s.watchMu.Unlock()
	return nil
}

// UnwatchSession releases one consumer. The official unsubscribe is sent only
// when the last one leaves and no internal module is still listening, so closing
// one pane cannot stop another's updates and a plugin cannot silence automation.
// Releasing an id that was never watched is a no-op, which makes teardown safe
// to run on every path.
func (s *NativeService) UnwatchSession(id string) {
	s.UnwatchSessionAgents(id, nil)
}

func (s *NativeService) UnwatchSessionAgents(id string, agentIDs []string) {
	s.unwatchSessionAgents(id, agentIDs, false)
}

func (s *NativeService) unwatchSessionAgents(id string, agentIDs []string, keepCold bool) {
	if id == "" {
		return
	}
	targets := normalizeAgentIDs(agentIDs)
	if len(targets) == 0 {
		targets = []string{"main"}
	}
	s.watchOpMu.Lock()
	defer s.watchOpMu.Unlock()
	s.watchMu.Lock()
	var droppedAgents []string
	released := 0
	if agents := s.agentWatchRefs[id]; agents != nil {
		for _, aid := range targets {
			if refs := agents[aid]; refs > 1 {
				agents[aid] = refs - 1
				released++
			} else if refs == 1 {
				delete(agents, aid)
				if !(aid == "main" && s.internalWatches[id]) {
					droppedAgents = append(droppedAgents, aid)
					delete(s.agentWatchGens[id], aid)
				}
				released++
			}
		}
		if len(agents) == 0 {
			delete(s.agentWatchRefs, id)
		}
	}
	if released > 0 {
		if refs := s.watchRefs[id]; refs > released {
			s.watchRefs[id] = refs - released
		} else {
			delete(s.watchRefs, id)
		}
	}
	if len(s.agentWatchGens[id]) == 0 {
		delete(s.agentWatchGens, id)
	}
	empty := s.watchRefs[id] == 0 && !s.internalWatches[id]
	if released > 0 {
		s.releaseAgentCacheLocked(id, droppedAgents, keepCold)
	}
	s.watchMu.Unlock()
	if released == 0 {
		return
	}
	if empty {
		s.kap.Unwatch(id)
	} else if len(droppedAgents) > 0 {
		s.kap.UnwatchAgents(id, droppedAgents)
	}
}

// releaseRef drops one reference and, when nothing holds the session any more,
// sends the official unsubscribe. Callers hold watchOpMu. A release with no
// reference to drop is a no-op: it must neither send a frame nor make an
// unrelated module's subscription look ended.
func (s *NativeService) releaseRef(id string, internal bool) {
	s.watchMu.Lock()
	held := false
	dropMain := false
	if internal {
		if s.internalWatches[id] {
			held = true
			delete(s.internalWatches, id)
			delete(s.internalWatchGens, id)
			if s.agentWatchRefs[id]["main"] == 0 {
				dropMain = true
			}
		}
	} else if agents := s.agentWatchRefs[id]; agents != nil && agents["main"] > 0 {
		held = true
		if agents["main"] > 1 {
			agents["main"] -= 1
		} else {
			delete(agents, "main")
			if len(agents) == 0 {
				delete(s.agentWatchRefs, id)
			}
			if !s.internalWatches[id] {
				dropMain = true
			}
		}
		if s.watchRefs[id] > 1 {
			s.watchRefs[id] -= 1
		} else {
			delete(s.watchRefs, id)
		}
	}
	empty := s.watchRefs[id] == 0 && !s.internalWatches[id]
	if dropMain {
		delete(s.agentWatchGens[id], "main")
		if len(s.agentWatchGens[id]) == 0 {
			delete(s.agentWatchGens, id)
		}
		s.clearReleasedAgentsLocked(id, []string{"main"})
	}
	s.watchMu.Unlock()
	if !held {
		return
	}
	if empty {
		s.kap.Unwatch(id)
	} else if dropMain {
		s.kap.UnwatchAgents(id, []string{"main"})
	}
}

func (s *NativeService) WatchTask(ctx context.Context, sessionID, agentID, taskID string, sinceOffset, tailBytes *int64) (*NativeTask, error) {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	if sid == "" || tid == "" {
		return nil, errors.New("缺少会话 ID 或任务 ID")
	}
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		aid = "main"
	}
	key := watchedTaskKey{sessionID: sid, agentID: aid, taskID: tid}
	s.watchOpMu.Lock()
	defer s.watchOpMu.Unlock()
	s.watchMu.Lock()
	if s.taskWatchRefs == nil {
		s.taskWatchRefs = map[watchedTaskKey]int{}
	}
	first := s.taskWatchRefs[key] == 0
	if !first && s.kap != nil && s.kap.TaskWatchGen(sid, aid, tid) == 0 {
		s.taskWatchRefs[key] = 0
		first = true
	}
	s.taskWatchRefs[key] += 1
	s.watchMu.Unlock()
	if !first {
		return nil, nil
	}
	createdCache := s.ensureSessionCache(sid)
	task, err := s.kap.WatchTask(ctx, sid, aid, tid, sinceOffset, tailBytes)
	if err != nil {
		s.watchMu.Lock()
		if s.taskWatchRefs[key] <= 1 {
			delete(s.taskWatchRefs, key)
		} else {
			s.taskWatchRefs[key] -= 1
		}
		if createdCache {
			s.clearReleasedTaskLocked(key)
		}
		s.watchMu.Unlock()
		return nil, err
	}
	s.watchMu.Lock()
	if s.taskWatchGens == nil {
		s.taskWatchGens = map[watchedTaskKey]uint64{}
	}
	if gen := s.kap.TaskWatchGen(sid, aid, tid); gen != 0 {
		s.taskWatchGens[key] = gen
	} else {
		delete(s.taskWatchGens, key)
	}
	s.watchMu.Unlock()
	return task, nil
}

func (s *NativeService) UnwatchTask(sessionID, agentID, taskID string) {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	if sid == "" || tid == "" {
		return
	}
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		aid = "main"
	}
	key := watchedTaskKey{sessionID: sid, agentID: aid, taskID: tid}
	s.watchOpMu.Lock()
	defer s.watchOpMu.Unlock()
	s.watchMu.Lock()
	refs := s.taskWatchRefs[key]
	if refs <= 0 {
		s.watchMu.Unlock()
		return
	}
	if refs > 1 {
		s.taskWatchRefs[key] = refs - 1
		s.watchMu.Unlock()
		return
	}
	delete(s.taskWatchRefs, key)
	delete(s.taskWatchGens, key)
	s.clearReleasedTaskLocked(key)
	s.watchMu.Unlock()
	s.kap.UnwatchTask(sid, aid, tid)
}

// WatchSessionInternal records an internal module's lasting interest in a
// session and subscribes when nothing else holds it. The interest is a set
// member, not a reference: automation re-asserts it every tick and never
// releases it, so counting it would grow until the process exits. The
// subscription therefore survives the last plugin unwatch, and the reconnecting
// event loop re-subscribes it from `kap.watched` like any other.
func (s *NativeService) WatchSessionInternal(id string) error {
	if id == "" {
		return errors.New("缺少会话 ID")
	}
	s.watchOpMu.Lock()
	defer s.watchOpMu.Unlock()
	s.watchMu.Lock()
	if s.internalWatches == nil {
		s.internalWatches = map[string]bool{}
	}
	mainHeld := s.internalWatches[id] || s.agentWatchRefs[id]["main"] > 0
	if mainHeld && s.kap != nil && !s.kap.HasSessionAgentWatch(id, "main") {
		if old := s.agentWatchRefs[id]["main"]; old > 0 {
			if cur := s.watchRefs[id]; cur > old {
				s.watchRefs[id] = cur - old
			} else {
				delete(s.watchRefs, id)
			}
			delete(s.agentWatchRefs[id], "main")
		}
		mainHeld = false
	}
	if !mainHeld {
		s.resetLiveGoalLocked(id)
	}
	s.internalWatches[id] = true
	s.watchMu.Unlock()
	if mainHeld {
		s.ensureSessionCache(id)
		return nil
	}
	createdCache := s.ensureSessionCache(id)
	if err := s.kap.Watch(id); err != nil {
		s.watchMu.Lock()
		delete(s.internalWatches, id)
		if createdCache {
			s.clearReleasedAgentsLocked(id, []string{"main"})
		} else {
			s.resetLiveGoalLocked(id)
		}
		s.watchMu.Unlock()
		return err
	}
	s.watchMu.Lock()
	if s.internalWatchGens == nil {
		s.internalWatchGens = map[string]uint64{}
	}
	if gen := s.kap.SessionAgentWatchGen(id, "main"); gen != 0 {
		s.internalWatchGens[id] = gen
	} else {
		delete(s.internalWatchGens, id)
	}
	s.watchMu.Unlock()
	return nil
}

// WatchedSessions reports the reference count per session. It is the observable
// proof that a release actually dropped the KAP subscription.
func (s *NativeService) WatchedSessions() map[string]int {
	s.watchMu.Lock()
	defer s.watchMu.Unlock()
	out := make(map[string]int, len(s.watchRefs))
	for id, refs := range s.watchRefs {
		out[id] = refs
	}
	return out
}

// HeldSessions reports every session with an open official subscription,
// counting the internal modules' standing interest as one holder each. It is
// what tells a release whether the stream still has a consumer.
func (s *NativeService) HeldSessions() map[string]int {
	s.watchMu.Lock()
	defer s.watchMu.Unlock()
	out := make(map[string]int, len(s.watchRefs))
	for id, refs := range s.watchRefs {
		out[id] = refs
	}
	for id := range s.internalWatches {
		out[id] += 1
	}
	return out
}

// sessionHeld reports whether anything still needs a session's event stream.
func (s *NativeService) sessionHeld(id string) bool {
	s.watchMu.Lock()
	defer s.watchMu.Unlock()
	return s.watchRefs[id] > 0 || s.internalWatches[id]
}

// mainAgentHeld reports whether the main agent's event stream (which carries
// primary approval interaction frames) is currently subscribed.
func (s *NativeService) mainAgentHeld(id string) bool {
	s.watchMu.Lock()
	defer s.watchMu.Unlock()
	return s.mainAgentHeldLocked(id)
}

func (s *NativeService) mainAgentHeldLocked(id string) bool {
	return s.internalWatches[id] || s.agentWatchRefs[id]["main"] > 0
}

func (s *NativeService) cacheHeldLocked(id string) bool {
	if s.watchRefs[id] > 0 || s.internalWatches[id] {
		return true
	}
	for key := range s.taskWatchRefs {
		if key.sessionID == id {
			return true
		}
	}
	return false
}

func (s *NativeService) deleteSessionCacheLocked(id string) {
	if s.sessionReads[id] > 0 {
		if ended := retainEndedInteractions(s.cache[id].interactions); len(ended) > 0 {
			if s.releasedInteractions == nil {
				s.releasedInteractions = map[string]map[string]NativeInteraction{}
			}
			if saved := s.releasedInteractions[id]; saved != nil {
				saved = maps.Clone(saved)
				maps.Copy(saved, ended)
				s.releasedInteractions[id] = saved
			} else {
				s.releasedInteractions[id] = ended
			}
		}
	} else {
		delete(s.sessionViewSeq, id)
	}
	delete(s.cache, id)
}

const (
	unheldSessionTTL   = 15 * time.Minute
	unheldSessionLimit = 256
)

// pruneSessionCacheLocked requires watchMu and mu, in that order.
func (s *NativeService) pruneSessionCacheLocked(now time.Time, listed map[string]bool) {
	unheld := make([]string, 0, len(s.cache))
	for id, cache := range s.cache {
		if s.cacheHeldLocked(id) || s.sessionReads[id] > 0 {
			continue
		}
		if listed != nil && !listed[id] || !cache.lastAccess.IsZero() && now.Sub(cache.lastAccess) >= unheldSessionTTL {
			s.deleteSessionCacheLocked(id)
			continue
		}
		unheld = append(unheld, id)
	}
	if len(unheld) <= unheldSessionLimit {
		return
	}
	slices.SortFunc(unheld, func(a, b string) int {
		if order := s.cache[a].lastAccess.Compare(s.cache[b].lastAccess); order != 0 {
			return order
		}
		return strings.Compare(a, b)
	})
	for _, id := range unheld[:len(unheld)-unheldSessionLimit] {
		s.deleteSessionCacheLocked(id)
	}
}

func clearMainLiveState(cache *cachedSession) {
	state := sessionState{status: "idle", activity: "idle", pending: "none"}
	if cache.baseState != nil {
		state.lastTurnReason = cache.session.LastTurnReason
	}
	if sessionIsArchivedOrDone(cache.session) {
		state.status = cache.session.Status
	}
	cache.baseState = &state
	cache.agent = nil
	cache.turnsError = ""
	cache.liveForeground = ""
	cache.ignoreTurnActivity = true
	cache.liveInteractionsCurrent = false
	cache.interactions = retainEndedInteractions(cache.interactions)
	cache.goal = nil
	cache.goalKnown = false
	cache.goalEpoch = 0
	cache.queuedInput = false
}

func (s *NativeService) clearReleasedAgentsLocked(id string, agents []string) {
	s.releaseAgentCacheLocked(id, agents, false)
}

func (s *NativeService) releaseAgentCacheLocked(id string, agents []string, keepCold bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !keepCold && !s.cacheHeldLocked(id) {
		s.deleteSessionCacheLocked(id)
		return
	}
	cache, exists := s.cache[id]
	if !exists || len(agents) == 0 {
		return
	}
	cache.tasks = maps.Clone(cache.tasks)
	cache.tasksKnown = maps.Clone(cache.tasksKnown)
	cache.subagentTurns = maps.Clone(cache.subagentTurns)
	for _, aid := range agents {
		delete(cache.tasksKnown, aid)
		delete(cache.subagentTurns, aid)
		for key, task := range cache.tasks {
			if taskAgentID(task) == aid {
				delete(cache.tasks, key)
			}
		}
		if aid == "main" {
			clearMainLiveState(&cache)
		}
	}
	cache.revision++
	reduceSessionState(&cache)
	s.cache[id] = cache
}

func (s *NativeService) clearReleasedTaskLocked(key watchedTaskKey) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.cacheHeldLocked(key.sessionID) {
		s.deleteSessionCacheLocked(key.sessionID)
		return
	}
	if s.agentWatchRefs[key.sessionID][key.agentID] > 0 || key.agentID == "main" && s.internalWatches[key.sessionID] {
		return
	}
	if cache, ok := s.cache[key.sessionID]; ok {
		cache.tasks = maps.Clone(cache.tasks)
		delete(cache.tasks, key.taskID)
		cache.revision++
		reduceSessionState(&cache)
		s.cache[key.sessionID] = cache
	}
}

func (s *NativeService) invalidateConnection(epoch uint64) {
	s.mu.Lock()
	for id, cache := range s.cache {
		if epoch == 0 || (cache.liveEpoch != epoch && cache.goalEpoch != epoch) {
			continue
		}
		clearMainLiveState(&cache)
		cache.liveEpoch = 0
		cache.tasks, cache.tasksKnown = nil, nil
		cache.subagentTurns = nil
		cache.todos, cache.notices = nil, nil
		cache.revision++
		cache.session.UpdatedAt = ""
		reduceSessionState(&cache)
		populateRenderedTurns(&cache)
		s.cache[id] = cache
		s.bus.PublishSnapshot("session:"+id, sessionViewFromCacheWithOrigins(cache, cache.turnOrigins))
	}
	s.mu.Unlock()
	s.wakeAutomation()
}

func (s *NativeService) sessionTasks(ctx context.Context, sessionID, statusFilter string) (map[string]any, error) {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	s.watchMu.Lock()
	s.mu.Lock()
	cached := s.cache[id]
	complete := cached.tasksKnown["main"] && (cached.liveEpoch == 0 || cached.liveEpoch == s.kap.connectionEpoch())
	for aid := range s.agentWatchRefs[id] {
		complete = complete && cached.tasksKnown[aid]
	}
	for key := range s.taskWatchRefs {
		if key.sessionID == id {
			complete = complete && cached.tasksKnown[key.agentID]
		}
	}
	for _, task := range cached.tasks {
		complete = complete && cached.tasksKnown[taskAgentID(task)]
	}
	s.mu.Unlock()
	s.watchMu.Unlock()
	var tasks []NativeTask
	if complete {
		tasks = sortedTasks(cached.tasks)
	} else {
		legacy, err := s.kap.LegacySessionTasks(ctx, id, statusFilter)
		if err != nil {
			return nil, err
		}
		s.mu.Lock()
		latest := s.cache[id]
		if latest.liveEpoch != 0 && latest.liveEpoch != s.kap.connectionEpoch() {
			latest.tasks, latest.tasksKnown = nil, nil
		}
		s.mu.Unlock()
		merged := make(map[string]NativeTask, len(legacy)+len(latest.tasks))
		for _, task := range legacy {
			if !latest.tasksKnown[taskAgentID(task)] {
				merged[task.TaskID] = preserveTaskDetached(task, latest.tasks[task.TaskID])
			}
		}
		for key, task := range latest.tasks {
			if latest.tasksKnown[taskAgentID(task)] || task != cached.tasks[key] {
				merged[key] = task
			}
		}
		tasks = sortedTasks(merged)
	}
	if filter := strings.TrimSpace(statusFilter); filter != "" {
		tasks = slices.DeleteFunc(tasks, func(task NativeTask) bool { return task.Status != filter })
	}
	if tasks == nil {
		tasks = []NativeTask{}
	}
	return map[string]any{"items": tasks, "tasks": tasks, "total": len(tasks)}, nil
}

func (s *NativeService) stopSessionTask(ctx context.Context, sessionID, agentID, taskID string) (any, error) {
	sid := strings.TrimSpace(sessionID)
	tid := strings.TrimSpace(taskID)
	if sid == "" || tid == "" {
		return nil, errors.New("缺少会话 ID 或任务 ID")
	}
	aid := strings.TrimSpace(agentID)
	if aid == "" {
		s.mu.Lock()
		if cached, ok := s.cache[sid]; ok {
			if existing, found := cached.tasks[tid]; found && existing.AgentID != "" {
				aid = existing.AgentID
			}
		}
		s.mu.Unlock()
	}
	if aid == "" {
		aid = "main"
	}
	task, wsErr := s.kap.StopTaskWS(ctx, sid, aid, tid)
	if wsErr == nil {
		if task != nil {
			s.mu.Lock()
			if cached, ok := s.cache[sid]; ok {
				if cached.tasks == nil {
					cached.tasks = map[string]NativeTask{}
				} else {
					cached.tasks = maps.Clone(cached.tasks)
				}
				cached.tasks[tid] = *task
				s.cache[sid] = cached
			}
			s.mu.Unlock()
		}
		return map[string]any{"stopped": true, "task": task}, nil
	}
	var native *NativeError
	if errors.As(wsErr, &native) {
		return nil, wsErr
	}
	legacy, legacyErr := s.kap.LegacyCancelTask(ctx, sid, tid)
	if legacyErr == nil {
		s.mu.Lock()
		if cached, ok := s.cache[sid]; ok {
			cached.tasks = maps.Clone(cached.tasks)
			cached.tasksKnown = maps.Clone(cached.tasksKnown)
			delete(cached.tasks, tid)
			delete(cached.tasksKnown, aid)
			cached.revision++
			reduceSessionState(&cached)
			s.cache[sid] = cached
		}
		s.mu.Unlock()
		return legacy, nil
	}
	return nil, wsErr
}

func taskStartTime(task NativeTask) time.Time {
	started, _ := time.Parse(time.RFC3339Nano, task.StartedAt)
	return started
}

func sortedTasks(taskMap map[string]NativeTask) []NativeTask {
	if len(taskMap) == 0 {
		return nil
	}
	ids := make([]string, 0, len(taskMap))
	for id := range taskMap {
		ids = append(ids, id)
	}
	slices.SortFunc(ids, func(a, b string) int {
		taskA, taskB := taskMap[a], taskMap[b]
		if activeA, activeB := activeTask(taskA), activeTask(taskB); activeA != activeB {
			if activeA {
				return -1
			}
			return 1
		}
		if order := taskStartTime(taskA).Compare(taskStartTime(taskB)); order != 0 {
			return order
		}
		return strings.Compare(a, b)
	})
	out := make([]NativeTask, 0, len(ids))
	for _, id := range ids {
		out = append(out, taskMap[id])
	}
	return out
}

type sessionState struct {
	status, activity, pending, lastTurnReason string
	busy, main                                bool
}

func stateFromSession(session NativeSession) *sessionState {
	return &sessionState{
		status: session.Status, activity: session.Activity, pending: session.PendingInteraction,
		lastTurnReason: session.LastTurnReason, busy: session.Busy, main: session.MainTurnActive,
	}
}

func taskAgentID(task NativeTask) string {
	return firstNonEmpty(task.AgentID, "main")
}

func preserveTaskDetached(task, previous NativeTask) NativeTask {
	if task.Detached == nil && taskAgentID(previous) == taskAgentID(task) {
		task.Detached = previous.Detached
	}
	return task
}

func activeTask(task NativeTask) bool {
	if task.Detached != nil && !*task.Detached {
		return false
	}
	switch task.Status {
	case "queued", "pending", "running", "stopping":
		return true
	}
	return false
}

func activeState(status string) bool {
	return status == "running" || status == "turn"
}

func terminalTurn(turn NativeTurn) bool {
	if turn.EndedAt != "" || turn.Outcome != "" || turn.EndReason != "" || turn.Error != nil {
		return true
	}
	switch turn.Status {
	case "ended", "completed", "failed", "error", "cancelled", "canceled", "interrupted", "aborted":
		return true
	}
	return false
}

func reduceSessionState(cache *cachedSession) {
	if cache.baseState == nil {
		cache.baseState = stateFromSession(cache.session)
	}
	base := cache.baseState
	session := &cache.session
	background := base.activity == "background" || base.status == "background"
	if cache.tasksKnown["main"] {
		background = false
	}
	for _, task := range cache.tasks {
		background = background || activeTask(task)
	}
	legacyBusy := base.activity != "" && base.activity != "idle" && !activeState(base.activity) && base.activity != "background"
	running := base.main || activeState(base.activity) || activeState(base.status) ||
		(base.busy && !legacyBusy && base.activity != "background" && base.status != "background")
	reason := base.lastTurnReason
	turnEnded := false
	lastWasProbe := false
	if !cache.ignoreTurnActivity && len(cache.turns) > 0 {
		last := cache.turns[len(cache.turns)-1]
		turnEnded = terminalTurn(last)
		if origin := cache.turnOrigins[last.TurnID]; origin != nil && origin.Kind == "keepalive_probe" {
			lastWasProbe = true
		}
		switch {
		case turnEnded:
			running = false
			if !lastWasProbe {
				reason = turnEndState(last)
			} else {
				// Terminal keepalive probe must not overwrite LastTurnReason or force Phase="error".
				reason = ""
				for i := len(cache.turns) - 2; i >= 0; i-- {
					t := cache.turns[i]
					if o := cache.turnOrigins[t.TurnID]; o != nil && o.Kind == "keepalive_probe" {
						continue
					}
					if terminalTurn(t) {
						reason = turnEndState(t)
						break
					}
				}
			}
		case activeState(last.Status):
			running = true
		}
	}
	if cache.liveForeground != "" {
		running = cache.liveForeground == "running"
	}

	pending := base.pending
	if cache.liveInteractionsCurrent {
		pending = "none"
	}
	for _, interaction := range cache.interactions {
		if interaction.Status == "ended" {
			continue
		}
		if interaction.Kind == "approval" || pending == "" || pending == "none" {
			pending = interaction.Kind
		}
	}
	var approvals []NativeApproval
	if pending != "none" || hasActiveLiveInteractions(cache.interactions) {
		approvals = turnApprovalsWithInteractions(cache.turns, cache.interactions, cache.liveInteractionsCurrent)
	}
	if approvals == nil {
		approvals = []NativeApproval{}
	}
	if len(approvals) > 0 && pending == "" {
		pending = "approval"
	}
	if len(approvals) == 0 && pending != "none" && len(cache.turns) > 0 && !hasActiveLiveInteractions(cache.interactions) {
		for _, item := range cache.turns[len(cache.turns)-1].Items {
			if cache.interactions[item.InteractionID].Status == "ended" || turnEnded && item.Stage == "awaiting_approval" {
				pending = "none"
				break
			}
		}
	}
	cache.approvals = approvals
	session.PendingInteraction = firstNonEmpty(pending, "none")
	session.MainTurnActive = running
	session.Busy = running || background || legacyBusy && !turnEnded && cache.liveForeground == ""
	session.LastTurnReason = reason
	session.Status, session.Activity = base.status, base.activity
	if running {
		session.Status, session.Activity = "running", "turn"
		if base.status == "turn" && cache.liveForeground == "" {
			session.Status = "turn"
		}
	} else if background {
		session.Status, session.Activity = "background", "background"
	} else if !session.Busy {
		if session.Status == "" || activeState(session.Status) || session.Status == "background" {
			session.Status = "idle"
		}
		if session.Activity != "" || cache.liveForeground != "" {
			session.Activity = "idle"
		}
	}
	if cache.agent != nil {
		agent := *cache.agent
		agent.Status = "idle"
		if running {
			agent.Status = "running"
		}
		cache.agent = &agent
	}
	switch {
	case session.PendingInteraction != "none":
		session.Phase = "awaiting_approval"
	case running:
		session.Phase = "running"
	case background:
		session.Phase = "background"
	case cache.turnsError != "" || reason == "failed" || reason == "error" ||
		(!lastWasProbe && (session.Status == "failed" || session.Status == "error") && reason == ""):
		session.Phase = "error"
	default:
		session.Phase = "idle"
	}
}

func sessionViewFromCache(cache cachedSession) SessionView {
	return sessionViewFromCacheWithOrigins(cache, nil)
}

func (s *NativeService) sessionViewWithOrigins(cache cachedSession) SessionView {
	if s == nil || s.db == nil || cache.session.ID == "" || len(cache.turns) == 0 {
		return sessionViewFromCache(cache)
	}
	return sessionViewFromCacheWithOrigins(cache, s.loadSessionTurnOrigins(cache.session.ID, cache.turns))
}

// Keep the live window aligned with session.view. Older turns remain available via session.history.
func trimLiveTurns(cache *cachedSession) {
	start := len(cache.turns) - sessionViewTurnLimit
	if start <= 0 {
		return
	}
	kept := make([]NativeTurn, 0, sessionViewTurnLimit)
	cache.renderedTurns = maps.Clone(cache.renderedTurns)
	cache.turnOrigins = maps.Clone(cache.turnOrigins)
	for _, turn := range cache.turns[:start] {
		if !terminalTurn(turn) {
			kept = append(kept, turn)
			continue
		}
		delete(cache.renderedTurns, turn.TurnID)
		delete(cache.turnOrigins, turn.TurnID)
	}
	cache.turns = append(kept, cache.turns[start:]...)
}

func turnCacheEligible(turns []NativeTurn, index int, mainTurnActive bool) bool {
	return turns[index].TurnID != "" && (index < len(turns)-1 || !mainTurnActive)
}

func renderCachedTurn(turn NativeTurn) cachedTurnMessages {
	msgs := turnMessages(turn)
	for i := range msgs {
		msgs[i].Streaming = false
	}
	var errMsg *NativeMessage
	if turn.Error != nil {
		errMsg = &NativeMessage{
			ID:        turn.TurnID + "-error",
			TurnID:    turn.TurnID,
			Role:      "error",
			Text:      turn.Error.Message,
			ErrorCode: turn.Error.Code,
		}
	}
	return cachedTurnMessages{messages: msgs, errorMsg: errMsg}
}

func populateRenderedTurns(cache *cachedSession) {
	cloned := false
	for index, turn := range cache.turns {
		if !turnCacheEligible(cache.turns, index, cache.session.MainTurnActive) {
			continue
		}
		if _, ok := cache.renderedTurns[turn.TurnID]; ok {
			continue
		}
		if !cloned {
			if cache.renderedTurns == nil {
				cache.renderedTurns = make(map[string]cachedTurnMessages, len(cache.turns))
			} else {
				cache.renderedTurns = maps.Clone(cache.renderedTurns)
			}
			cloned = true
		}
		cache.renderedTurns[turn.TurnID] = renderCachedTurn(turn)
	}
}

func invalidateRenderedTurn(cache *cachedSession, turnID string) {
	if turnID == "" || len(cache.renderedTurns) == 0 {
		return
	}
	if _, ok := cache.renderedTurns[turnID]; !ok {
		return
	}
	cache.renderedTurns = maps.Clone(cache.renderedTurns)
	delete(cache.renderedTurns, turnID)
}

func pruneRenderedTurns(cache *cachedSession, removed map[string]bool) {
	if len(removed) == 0 || len(cache.renderedTurns) == 0 {
		return
	}
	for tid := range cache.renderedTurns {
		if removed[tid] {
			cache.renderedTurns = maps.Clone(cache.renderedTurns)
			maps.DeleteFunc(cache.renderedTurns, func(id string, _ cachedTurnMessages) bool { return removed[id] })
			return
		}
	}
}

func sessionViewFromCacheWithOrigins(cache cachedSession, origins map[string]*NativeTurnOrigin) SessionView {
	if cache.baseState == nil {
		reduceSessionState(&cache)
	}
	capHint := 0
	for index, turn := range cache.turns {
		if turnCacheEligible(cache.turns, index, cache.session.MainTurnActive) {
			if cached, ok := cache.renderedTurns[turn.TurnID]; ok {
				capHint += len(cached.messages)
				if cached.errorMsg != nil {
					capHint++
				}
				continue
			}
		}
		capHint += len(turn.Items)
		if turn.Error != nil {
			capHint++
		}
	}
	messages := make([]NativeMessage, 0, capHint)
	turns := make([]NativeTurnMeta, 0, len(cache.turns))
	for index, turn := range cache.turns {
		origin := origins[turn.TurnID]
		base := len(messages)
		if cached, ok := cache.renderedTurns[turn.TurnID]; ok && turnCacheEligible(cache.turns, index, cache.session.MainTurnActive) {
			messages = append(messages, cached.messages...)
			if cached.errorMsg != nil {
				messages = append(messages, *cached.errorMsg)
			}
		} else {
			messages = append(messages, turnMessages(turn)...)
			if index != len(cache.turns)-1 || !cache.session.MainTurnActive {
				for i := base; i < len(messages); i++ {
					messages[i].Streaming = false
				}
			}
			if turn.Error != nil {
				messages = append(messages, NativeMessage{ID: turn.TurnID + "-error", TurnID: turn.TurnID, Role: "error", Text: turn.Error.Message, ErrorCode: turn.Error.Code})
			}
		}
		if origin != nil {
			for i := base; i < len(messages); i++ {
				messages[i].Origin = origin
			}
		}
		turns = append(turns, NativeTurnMeta{
			TurnID:       turn.TurnID,
			Ordinal:      turn.Ordinal,
			Kind:         turn.Kind,
			Status:       turn.Status,
			Outcome:      turn.Outcome,
			EndReason:    turn.EndReason,
			Continuation: turn.Continuation,
			StartedAt:    turn.StartedAt,
			EndedAt:      turn.EndedAt,
			DurationMS:   turn.DurationMS,
			Error:        turn.Error,
			Usage:        turn.Usage,
			Steps:        turn.Steps,
			Retry:        turn.Retry,
			Origin:       origin,
		})
	}
	return SessionView{
		Session:    cache.session,
		Phase:      cache.session.Phase,
		Messages:   messages,
		Approvals:  cache.approvals,
		Goal:       cache.goal,
		Turns:      turns,
		Tasks:      sortedTasks(cache.tasks),
		Agent:      cache.agent,
		Todos:      cache.todos,
		Notices:    cache.notices,
		TurnsError: cache.turnsError,
	}
}

func boundedText(value any, limit int) string {
	text := ""
	switch typed := value.(type) {
	case string:
		text = typed
	case nil:
	default:
		data, _ := json.Marshal(value)
		if len(data) > limit {
			for limit > 0 && !utf8.RuneStart(data[limit]) {
				limit--
			}
			return string(data[:limit]) + "\n…（内容已截断）"
		}
		text = string(data)
	}
	if len(text) > limit {
		for limit > 0 && !utf8.RuneStart(text[limit]) {
			limit--
		}
		return text[:limit] + "\n…（内容已截断）"
	}
	return text
}

func turnMessages(turn NativeTurn) []NativeMessage {
	messages := make([]NativeMessage, 0, len(turn.Items))
	for index, item := range turn.Items {
		id := item.ItemID
		if id == "" {
			id = fmt.Sprintf("%s-item-%d", turn.TurnID, index)
		}
		message := NativeMessage{ID: id, TurnID: turn.TurnID, At: item.CreatedAt}
		reasoning := item.reasoningText()
		switch item.Type {
		case "user_message", "assistant_message":
			message.Role = "user"
			if item.Type == "assistant_message" {
				message.Role = "assistant"
			}
			message.Text = boundedText(item.Text, 20000)
			message.Attachments = item.Attachments
			message.ToolCalls = item.ToolCalls
		case "reasoning", "thinking":
			message.Role = "assistant"
		case "tool_call":
			message.Role, message.Tool = "tool", item.Name
			preview := item.toolPreview
			if preview == nil {
				rendered := renderToolPreview(id, item)
				preview = &rendered
			}
			message.Text, message.ToolCalls = preview.text, preview.calls
		case "notification":
			message.Role, message.Text = "system", boundedText(item.Text, 4000)
		default:
			continue
		}
		message.Reasoning = boundedText(reasoning, 20000)
		message.Streaming = reasoning != "" && item.Status != "ended"
		messages = append(messages, message)
	}
	return messages
}

type cachedToolPreview struct {
	text  string
	calls []NativeToolCall
}

func renderToolPreview(id string, item NativeItem) cachedToolPreview {
	output := item.Output
	if item.Error != nil {
		output = item.Error
	}
	text, bounded := boundedToolOutput(output)
	if item.Error != nil {
		text = "错误：" + boundedText(text, 4000)
	} else if slices.ContainsFunc(item.Media, NativeMedia.isImage) {
		text = cleanToolImageMarkup(text)
	} else if text == "" {
		text = "（" + item.Stage + "）"
	}
	return cachedToolPreview{text: text, calls: []NativeToolCall{toolCallFromItemWithOutput(id, item, bounded)}}
}

func toolCallFromItemWithOutput(id string, item NativeItem, boundedOutput any) NativeToolCall {
	status := item.Status
	switch {
	case item.Stage == "awaiting_approval" && item.Status != "ended":
		status = "waiting"
	case item.Outcome != "":
		status = item.Outcome
	case item.Error != nil:
		status = "failed"
	case item.Status == "ended":
		status = "completed"
	case status == "":
		status = "running"
	}
	input := item.Input
	if input == nil && item.InputText != "" {
		input = item.InputText
	}
	return NativeToolCall{
		ID:        id,
		Name:      item.Name,
		Status:    status,
		Input:     boundedToolValue(input),
		Output:    boundedOutput,
		Duration:  item.Duration,
		StartedAt: item.StartedAt,
		EndedAt:   item.EndedAt,
		TaskID:    item.TaskID,
	}
}

func boundedToolOutput(value any) (string, any) {
	switch typed := value.(type) {
	case nil:
		return "", nil
	case string:
		bounded := boundedText(typed, cachedItemDisplayLimit)
		return bounded, bounded
	default:
		data, err := json.Marshal(value)
		if err != nil {
			return "", value
		}
		if len(data) > cachedItemDisplayLimit {
			bounded := boundedText(toolJSONPrefix(data), cachedItemDisplayLimit)
			return bounded, bounded
		}
		return string(data), value
	}
}

func boundedToolValue(value any) any {
	if _, ok := value.(string); !ok {
		value = compactToolValue(value, true)
	}
	if text, ok := value.(string); ok {
		return boundedText(text, cachedItemDisplayLimit)
	}
	return value
}

func hasActiveLiveInteractions(interactions map[string]NativeInteraction) bool {
	for _, item := range interactions {
		if item.Status != "ended" {
			return true
		}
	}
	return false
}

func retainEndedInteractions(interactions map[string]NativeInteraction) map[string]NativeInteraction {
	if len(interactions) == 0 {
		return nil
	}
	var ended map[string]NativeInteraction
	for id, item := range interactions {
		if item.Status == "ended" {
			if ended == nil {
				ended = make(map[string]NativeInteraction)
			}
			ended[id] = item
		}
	}
	return ended
}

func turnApprovals(turns []NativeTurn) []NativeApproval {
	return turnApprovalsWithInteractions(turns, nil, false)
}

func turnApprovalsWithInteractions(turns []NativeTurn, interactions map[string]NativeInteraction, liveAuthoritative bool) []NativeApproval {
	approvals := []NativeApproval{}
	seen := map[string]bool{}
	for _, turn := range turns {
		if terminalTurn(turn) {
			continue
		}
		for _, item := range turn.Items {
			if item.Type != "tool_call" || item.InteractionID == "" || item.Status == "ended" || seen[item.InteractionID] {
				continue
			}
			interaction, hasLive := interactions[item.InteractionID]
			if liveAuthoritative && !hasLive {
				continue
			}
			if interaction.Status == "ended" || interaction.Kind == "question" {
				continue
			}
			approval := nativeApproval(item.InteractionID, item.Name, boundedText(item.Input, 4000), item.Display)
			if item.Stage != "awaiting_approval" && !approval.pendingPlan {
				continue
			}
			if item.InputText != "" && !approval.pendingPlan {
				approval.Detail = boundedText(item.InputText, 4000)
			}
			approval.ToolCallID = item.ItemID
			approval.ToolName = item.Name
			approval.ToolInput = item.Input
			seen[item.InteractionID] = true
			approvals = append(approvals, approval.NativeApproval)
		}
	}
	ids := make([]string, 0, len(interactions))
	for id := range interactions {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	for _, id := range ids {
		item := interactions[id]
		if seen[id] || item.Status == "ended" {
			continue
		}
		switch item.Kind {
		case "question":
			if len(item.Request.Questions) > 0 {
				approvals = append(approvals, NativeApproval{ID: id, Title: "需要你的回答", Questions: item.Request.Questions})
			}
		case "approval":
			entry := nativeApproval(id, item.Request.ToolName, item.Request.Action, item.Request.Display).NativeApproval
			entry.ToolName = item.Request.ToolName
			approvals = append(approvals, entry)
		}
	}
	return approvals
}

type approvalDisplay struct {
	NativeApproval
	pendingPlan bool
}

func nativeApproval(id, title, detail string, raw json.RawMessage) approvalDisplay {
	var display struct {
		Kind   string `json:"kind"`
		Plan   string `json:"plan"`
		Review struct {
			State string `json:"state"`
		} `json:"review"`
		Options []NativeOption `json:"options"`
	}
	_ = json.Unmarshal(raw, &display)
	approval := NativeApproval{ID: id, Title: title, Detail: detail}
	if display.Kind == "plan_review" {
		approval.Detail = boundedText(display.Plan, 4000)
	}
	for _, option := range display.Options {
		if option.Label == "" {
			continue
		}
		if option.Value == "" {
			option.Value = option.Label
		}
		if option.Decision == "" && display.Kind == "plan_review" {
			switch option.Value {
			case "Revise", "Reject and Exit":
				option.Decision = "rejected"
			}
		}
		approval.Options = append(approval.Options, option)
	}
	if len(approval.Options) == 0 {
		approval.Options = []NativeOption{{Label: "批准", Value: "approved"}, {Label: "拒绝", Value: "rejected"}}
	}
	return approvalDisplay{NativeApproval: approval, pendingPlan: display.Kind == "plan_review" && display.Review.State == "pending"}
}

func (s *NativeService) applyFrame(frame NativeFrame) {
	if frame.Type == "session.removed" || frame.Type == "session.deleted" || frame.Type == "session.archived" {
		sid := strings.TrimSpace(frame.SessionID)
		if sid == "" && len(frame.Raw) > 0 {
			var extra struct {
				ID        string `json:"id"`
				SessionID string `json:"session_id"`
				Session   struct {
					ID string `json:"id"`
				} `json:"session"`
			}
			if json.Unmarshal(frame.Raw, &extra) == nil {
				sid = firstNonEmpty(extra.SessionID, extra.ID, extra.Session.ID)
			}
		}
		if sid != "" {
			s.markSessionExplicitlyRemoved(sid)
		}
	}
	if frame.SessionID == "" {
		return
	}
	switch frame.Type {
	case "turn.started", "turn.ended", "turns", "turns.removed", "task", "task.list", "task.output", "agent", "context", "interaction", "goal", "compaction.completed", "compaction.cancelled", "compaction.blocked":
		defer s.wakeAutomation()
	}
	if frame.Type == "task.output" {
		const maxTaskOutputChunkBytes = 65536
		text := frame.Text
		offset := frame.Offset
		if len(text) <= maxTaskOutputChunkBytes {
			s.bus.Publish("session:"+frame.SessionID, map[string]any{
				"type":      "task.output",
				"sessionId": frame.SessionID,
				"agentId":   frame.AgentID,
				"taskId":    frame.TaskID,
				"offset":    offset,
				"text":      text,
			})
			return
		}
		// Split oversized output along valid UTF-8 rune boundaries while advancing
		// the byte offset by each emitted chunk's exact length, preserving full
		// byte-offset continuity for downstream subscribers.
		for len(text) > 0 {
			cut := maxTaskOutputChunkBytes
			if cut >= len(text) {
				cut = len(text)
			} else {
				for cut > 0 && !utf8.RuneStart(text[cut]) {
					cut--
				}
				if cut == 0 {
					_, size := utf8.DecodeRuneInString(text)
					if size <= 0 {
						size = 1
					}
					cut = size
				}
			}
			chunk := strings.Clone(text[:cut])
			s.bus.Publish("session:"+frame.SessionID, map[string]any{
				"type":      "task.output",
				"sessionId": frame.SessionID,
				"agentId":   frame.AgentID,
				"taskId":    frame.TaskID,
				"offset":    offset,
				"text":      chunk,
			})
			offset += int64(len(chunk))
			text = text[cut:]
		}
		return
	}
	if frame.Type == "goal" && frame.epoch != 0 && (s.kap == nil || frame.epoch != s.kap.connectionEpoch()) {
		return
	}
	isSubagent := frame.AgentID != "" && frame.AgentID != "main"
	s.watchMu.Lock()
	s.mu.Lock()
	aid := firstNonEmpty(frame.AgentID, "main")
	wanted := frame.epoch == 0 || s.agentWatchRefs[frame.SessionID][aid] > 0 ||
		(aid == "main" && s.internalWatches[frame.SessionID]) ||
		(frame.Type == "task" && s.taskWatchRefs[watchedTaskKey{frame.SessionID, aid, frame.AsTask().TaskID}] > 0)
	s.watchMu.Unlock()
	if isSubagent {
		frameTurnID := frame.TurnID
		if frameTurnID == "" {
			frameTurnID = frame.Turn.TurnID
		}
		if frameTurnID != "" && s.isTurnRemovedLocked(frame.SessionID, frameTurnID) {
			s.mu.Unlock()
			return
		}
		if cache, ok := s.cache[frame.SessionID]; ok && wanted {
			switch frame.Type {
			case "turn.started":
				if cache.subagentTurns == nil {
					cache.subagentTurns = map[string]string{}
				} else {
					cache.subagentTurns = maps.Clone(cache.subagentTurns)
				}
				cache.subagentTurns[aid] = frameTurnID
				s.recordFrameActivity(&cache, frame)
				s.cache[frame.SessionID] = cache
			case "turn.ended", "task", "task.list":
				if frame.Type == "turn.ended" {
					if current := cache.subagentTurns[aid]; current != "" && frameTurnID != "" && current != frameTurnID {
						break
					}
					clearForegroundTasks(&cache, aid)
				} else {
					frame = applyTaskFrameToCache(&cache, frame)
				}
				s.recordFrameActivity(&cache, frame)
				reduceSessionState(&cache)
				populateRenderedTurns(&cache)
				s.cache[frame.SessionID] = cache
				s.bus.PublishSnapshot("session:"+frame.SessionID, sessionViewFromCacheWithOrigins(cache, cache.turnOrigins))
			}
		}
		s.publishActivity(frame)
		s.mu.Unlock()
		return
	}
	if frame.Type == "turns.removed" {
		s.recordRemovedTurnsLocked(frame.SessionID, frame.TurnIDs)
	} else {
		frameTurnID := frame.TurnID
		if frameTurnID == "" {
			frameTurnID = frame.Turn.TurnID
		}
		if frameTurnID != "" && s.isTurnRemovedLocked(frame.SessionID, frameTurnID) {
			s.mu.Unlock()
			return
		}
	}
	cache, ok := s.cache[frame.SessionID]
	var (
		publishView        bool
		viewSnap           cachedSession
		needsOriginRefresh bool
		originVer          int64
		frameTurnID        = firstNonEmpty(frame.TurnID, frame.Turn.TurnID)
	)
	if ok && wanted {
		originVer = s.turnOriginVersion.Load()
		s.recordFrameActivity(&cache, frame)
		switch frame.Type {
		case "turns":
			cache.turns = s.filterRemovedTurnsLocked(frame.SessionID, frame.Turns)
			compactCachedTurns(cache.turns)
			cache.renderedTurns = nil
			cache.turnsKnown = true
			cache.turnsRevision++
			cache.turnsError = ""
			cache.ignoreTurnActivity = false
		case "turns.failed":
			cache.turnsRevision++
			cache.turnsError = frame.Msg
			if cache.turnsError == "" {
				cache.turnsError = fmt.Sprintf("会话内容加载失败（%d）", frame.CodeInt())
			}
		case "turn.started", "turn.ended":
			frame.Turn.TurnID = firstNonEmpty(frame.Turn.TurnID, frame.TurnID)
			if frame.Type == "turn.started" && frame.Turn.Status == "" {
				frame.Turn.Status = "running"
			} else if frame.Type == "turn.ended" && !terminalTurn(frame.Turn) {
				frame.Turn.Status = "ended"
			}
			cache.ignoreTurnActivity = false
			cache.turns = slices.Clone(cache.turns)
			cache.turnsKnown = true
			cache.turnsRevision++
			found := false
			for index := range cache.turns {
				if cache.turns[index].TurnID == frame.Turn.TurnID {
					updated := frame.Turn
					if len(updated.Items) == 0 {
						updated.Items = slices.Clone(cache.turns[index].Items)
					}
					if len(updated.Steps) == 0 {
						updated.Steps = cache.turns[index].Steps
					}
					if updated.Usage == nil {
						updated.Usage = cache.turns[index].Usage
					}
					if updated.Error == nil {
						updated.Error = cache.turns[index].Error
					}
					compactCachedTurn(&updated)
					cache.turns[index] = updated
					found = true
					break
				}
			}
			if !found {
				compactCachedTurn(&frame.Turn)
				cache.turns = append(cache.turns, frame.Turn)
			}
			invalidateRenderedTurn(&cache, frame.Turn.TurnID)
			if cache.turns[len(cache.turns)-1].TurnID == frame.Turn.TurnID {
				cache.liveForeground = "running"
				if frame.Type == "turn.ended" {
					cache.liveForeground = "idle"
					cache.interactions = retainEndedInteractions(cache.interactions)
					cache.liveInteractionsCurrent = true
					clearForegroundTasks(&cache, aid)
				}
			}
		case "turn.updated":
			for index := range cache.turns {
				if cache.turns[index].TurnID != frame.TurnID {
					continue
				}
				cache.turns = slices.Clone(cache.turns)
				turn := cache.turns[index]
				if frame.Step != nil {
					steps := slices.Clone(turn.Steps)
					replaced := false
					for stepIdx := range steps {
						if steps[stepIdx].Index == frame.Step.Index {
							steps[stepIdx] = *frame.Step
							replaced = true
							break
						}
					}
					if !replaced {
						steps = append(steps, *frame.Step)
					}
					turn.Steps = steps
				}
				if len(bytes.TrimSpace(frame.Retry)) == 0 || string(bytes.TrimSpace(frame.Retry)) == "null" {
					turn.Retry = nil
				} else {
					turn.Retry = append(json.RawMessage(nil), frame.Retry...)
				}
				cache.turns[index] = turn
				break
			}
		case "interaction":
			if id := frame.NativeInteraction.ID; id != "" && cache.interactions[id].Status != "ended" {
				if cache.interactions == nil {
					cache.interactions = make(map[string]NativeInteraction)
				} else {
					cache.interactions = maps.Clone(cache.interactions)
				}
				interaction := frame.NativeInteraction
				if interaction.Status == "ended" {
					interaction = NativeInteraction{ID: id, Status: interaction.Status, Kind: interaction.Kind}
				}
				interaction.turnID = firstNonEmpty(frame.TurnID, frame.Turn.TurnID)
				cache.interactions[interaction.ID] = interaction
				cache.interactionRevision++
				cache.liveInteractionsCurrent = true
			}
		case "task.list", "task":
			frame = applyTaskFrameToCache(&cache, frame)
		case "agent":
			agentState := frame.AsAgentState()
			cache.agent = &agentState
			if agentState.Model != "" {
				cache.session.Model = agentState.Model
			}
			switch {
			case activeState(agentState.Status) || agentState.Compacting:
				cache.liveForeground = "running"
			case agentState.Status == "idle":
				cache.liveForeground = "idle"
			}
		case "context":
			if frame.ContextTokens != nil {
				usage := &NativeUsage{ContextTokens: *frame.ContextTokens}
				if frame.MaxContextTokens != nil {
					limit := *frame.MaxContextTokens
					usage.ContextLimit = &limit
				} else if cache.session.Usage != nil {
					usage.ContextLimit = cache.session.Usage.ContextLimit
				}
				cache.session.Usage = usage
			}
		case "queue":
			// Only keep occupancy. An unreadable queue cannot prove the user
			// has no prompt waiting to run.
			var queue struct {
				Inputs []struct{} `json:"inputs"`
			}
			cache.queuedInput = json.Unmarshal(frame.Raw, &queue) != nil || queue.Inputs == nil || len(queue.Inputs) > 0
		case "todo":
			cache.todos = slices.Clone(frame.TodoItems)
		case "notice":
			notice := frame.AsNotice()
			notices := append(slices.Clone(cache.notices), notice)
			if len(notices) > 20 {
				notices = slices.Delete(notices, 0, len(notices)-20)
			}
			cache.notices = notices
		case "item.started", "item.ended", "item.updated", "item.delta", "item.removed", "reasoning.delta", "thinking.delta":
			for turnIndex := range cache.turns {
				if cache.turns[turnIndex].TurnID != frame.TurnID {
					continue
				}
				cache.turns = slices.Clone(cache.turns)
				items := slices.Clone(cache.turns[turnIndex].Items)
				cache.turns[turnIndex].Items = items
				index := -1
				itemID := frame.ItemID
				if itemID == "" {
					itemID = frame.Item.ItemID
				}
				for itemIndex := range items {
					if itemID != "" && items[itemIndex].ItemID == itemID {
						index = itemIndex
						break
					}
				}
				switch frame.Type {
				case "item.started", "item.ended":
					item := frame.Item
					compactCachedItem(&item, terminalTurn(cache.turns[turnIndex]))
					if index < 0 {
						cache.turns[turnIndex].Items = append(items, item)
					} else {
						cache.turns[turnIndex].Items[index] = item
					}
				case "item.removed":
					if index >= 0 {
						cache.turns[turnIndex].Items = slices.Delete(items, index, index+1)
					}
				case "item.updated":
					if index >= 0 {
						items[index].applyPatch(frame.Set, terminalTurn(cache.turns[turnIndex]))
					}
				case "item.delta", "reasoning.delta", "thinking.delta":
					if index >= 0 {
						field := frame.Field
						if field == "" && frame.Type != "item.delta" {
							field = strings.TrimSuffix(frame.Type, ".delta")
						}
						items[index].appendDelta(field, frame.Delta)
					}
				}
				invalidateRenderedTurn(&cache, frame.TurnID)
			}
		case "turns.removed":
			removed := map[string]bool{}
			for _, id := range frame.TurnIDs {
				if id != "" {
					removed[id] = true
				}
			}
			s.recordRemovedTurnsLocked(frame.SessionID, frame.TurnIDs)
			kept := make([]NativeTurn, 0, len(cache.turns))
			for _, turn := range cache.turns {
				if !removed[turn.TurnID] {
					kept = append(kept, turn)
				}
			}
			cache.turns = kept
			cache.turnsKnown = true
			cache.turnsRevision++
			pruneRenderedTurns(&cache, removed)
			if len(cache.turnOrigins) > 0 {
				cleaned := make(map[string]*NativeTurnOrigin, len(cache.turnOrigins))
				for tid, orig := range cache.turnOrigins {
					if !removed[tid] {
						cleaned[tid] = orig
					}
				}
				cache.turnOrigins = cleaned
			}
			if cache.turnOriginsVersion == originVer {
				cache.turnOriginsRevision = cache.turnsRevision
			}
			if len(kept) == 0 {
				cache.liveForeground = "idle"
			}
		case "goal":
			cache.goal = normalizeGoalRaw(frame.Goal)
			cache.goalKnown = len(bytes.TrimSpace(frame.Goal)) > 0 || isDesktopEmptyGoalFrame(frame)
			cache.goalEpoch = 0
			if cache.goalKnown {
				cache.goalEpoch = frame.epoch
			}
		}
		if frame.Type == "turn.started" && frame.Turn.TurnID != "" {
			if probeOrigin := s.matchInFlightKeepAliveProbe(frame.SessionID, frame.Turn.TurnID); probeOrigin != nil {
				if cache.turnOrigins == nil {
					cache.turnOrigins = map[string]*NativeTurnOrigin{frame.Turn.TurnID: probeOrigin}
				} else {
					cache.turnOrigins = maps.Clone(cache.turnOrigins)
					cache.turnOrigins[frame.Turn.TurnID] = probeOrigin
				}
			}
		}
		switch frame.Type {
		case "turns", "turn.started", "turn.ended":
			trimLiveTurns(&cache)
			needsOriginRefresh = len(cache.turns) > 0
		case "item.started", "item.ended":
			needsOriginRefresh = frame.Item.Type == "user_message" && len(cache.turns) > 0
		}
		if !needsOriginRefresh && len(cache.turns) > 0 && (cache.turnOriginsVersion != originVer || cache.turnOriginsRevision != cache.turnsRevision) {
			needsOriginRefresh = true
		}
		reduceSessionState(&cache)
		populateRenderedTurns(&cache)
		s.cache[frame.SessionID] = cache
		viewSnap = cache
		publishView = true
	}

	if publishView && needsOriginRefresh && s.db != nil && len(viewSnap.turns) > 0 {
		snapTurnsRev := viewSnap.turnsRevision
		s.mu.Unlock()
		loadedOrigins := s.loadSessionTurnOrigins(frame.SessionID, viewSnap.turns)
		if len(viewSnap.turnOrigins) > 0 {
			if loadedOrigins == nil {
				loadedOrigins = map[string]*NativeTurnOrigin{}
			}
			for tid, orig := range viewSnap.turnOrigins {
				if _, exists := loadedOrigins[tid]; !exists && orig != nil && orig.Kind == "keepalive_probe" {
					loadedOrigins[tid] = orig
				}
			}
		}
		s.mu.Lock()
		var frameOrigin *NativeTurnOrigin
		if cur, exists := s.cache[frame.SessionID]; exists && cur.turnsRevision == snapTurnsRev {
			cur.turnOrigins = loadedOrigins
			cur.turnOriginsRevision = snapTurnsRev
			cur.turnOriginsVersion = originVer
			reduceSessionState(&cur)
			populateRenderedTurns(&cur)
			s.cache[frame.SessionID] = cur
			if frameTurnID != "" && loadedOrigins != nil {
				frameOrigin = loadedOrigins[frameTurnID]
			}
			if frameOrigin == nil && frameTurnID != "" {
				frameOrigin = s.inFlightKeepAliveProbeOrigin(frame.SessionID, frameTurnID)
			}
			s.bus.PublishSnapshot("session:"+frame.SessionID, sessionViewFromCacheWithOrigins(cur, loadedOrigins))
		} else {
			if frameTurnID != "" {
				if loadedOrigins != nil {
					frameOrigin = loadedOrigins[frameTurnID]
				}
				if frameOrigin == nil && exists && cur.turnOrigins != nil {
					frameOrigin = cur.turnOrigins[frameTurnID]
				}
				if frameOrigin == nil {
					frameOrigin = s.inFlightKeepAliveProbeOrigin(frame.SessionID, frameTurnID)
				}
			}
		}
		if frameTurnID == "" || !s.isTurnRemovedLocked(frame.SessionID, frameTurnID) {
			s.publishActivityWithOrigin(frame, frameOrigin)
		}
		s.mu.Unlock()
	} else {
		var frameOrigin *NativeTurnOrigin
		if frameTurnID != "" {
			if publishView && viewSnap.turnOrigins != nil {
				frameOrigin = viewSnap.turnOrigins[frameTurnID]
			}
			if frameOrigin == nil {
				frameOrigin = s.inFlightKeepAliveProbeOrigin(frame.SessionID, frameTurnID)
			}
		}
		if publishView {
			s.bus.PublishSnapshot("session:"+frame.SessionID, sessionViewFromCacheWithOrigins(viewSnap, viewSnap.turnOrigins))
		}
		s.publishActivityWithOrigin(frame, frameOrigin)
		s.mu.Unlock()
	}
	if frame.Type == "compaction.completed" || frame.Type == "compaction.cancelled" || frame.Type == "compaction.blocked" {
		s.finishCompaction(frame)
	}
	s.noteUserMessageFromFrame(frame)
	if ok && frame.Type == "turn.ended" && frame.Turn.Error != nil && frame.Turn.Error.StatusCode == http.StatusTooManyRequests {
		turnID := firstNonEmpty(frame.Turn.TurnID, frame.TurnID)
		var userMsgID, userText string
		s.mu.Lock()
		if cur, exists := s.cache[frame.SessionID]; exists {
			for i := len(cur.turns) - 1; i >= 0; i-- {
				if cur.turns[i].TurnID == turnID {
					for _, it := range cur.turns[i].Items {
						if it.isUserPrompt() {
							userMsgID = it.ItemID
							userText = firstNonEmpty(strings.TrimSpace(it.Text), strings.TrimSpace(it.InputText))
							break
						}
					}
					break
				}
			}
		}
		s.mu.Unlock()
		if s.isKeepAliveProbeTurn(context.Background(), frame.SessionID, turnID, userMsgID, userText) {
			intentID := ""
			leaseID := ""
			if origin := s.turnOriginForSessionTurn(frame.SessionID, turnID, userMsgID); origin != nil {
				intentID, leaseID = origin.IntentID, origin.LeaseID
			} else if tok, hasTok := extractKeepAliveIntentToken(userText); hasTok {
				intentID = tok
			}
			s.terminateLeaseOnProbe429(frame.SessionID, intentID, leaseID, turnID)
		} else {
			s.publishRateLimitedEvent(frame.SessionID)
		}
	}
}

func recoverAutomationIntentsOnStartup(ctx context.Context, db *sql.DB, now time.Time) error {
	nowText := storage.SortableTime(now)
	return storage.Transaction(ctx, db, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT id,result FROM automation_intents WHERE state IN ('pending','acknowledged') OR (kind='idle_keepalive' AND state='sent')`)
		if err != nil {
			return err
		}
		type pendingRow struct {
			id     string
			result string
		}
		var list []pendingRow
		for rows.Next() {
			var item pendingRow
			if err := rows.Scan(&item.id, &item.result); err != nil {
				rows.Close()
				return err
			}
			list = append(list, item)
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return err
		}
		rows.Close()

		for _, item := range list {
			merged := mergeAutomationReceipt(item.result, automationIntentReceipt{
				State:         "unknown",
				Note:          "核心重启后无法确认原请求结果，不会自动重发",
				Anomaly:       true,
				AnomalyReason: "restart_unconfirmed",
				UpdatedAt:     nowText,
			})
			if _, err := tx.ExecContext(ctx, `UPDATE automation_intents SET state='unknown',result=?,updated_at=? WHERE id=?`, merged, nowText, item.id); err != nil {
				return err
			}
		}
		return nil
	})
}

func (s *NativeService) tryEnterAutomationCommit() (func(), bool) {
	s.commitGateMu.Lock()
	if s.automationPausedForSwitch || s.switchPauseCount > 0 || s.isSafe() {
		s.commitGateMu.Unlock()
		return nil, false
	}
	s.automationCommitWG.Add(1)
	s.commitGateMu.Unlock()
	var once sync.Once
	return func() {
		once.Do(func() {
			s.automationCommitWG.Done()
		})
	}, true
}

func (s *NativeService) acquireAccountConsumeLock(key string) (func(), bool) {
	k := strings.TrimSpace(key)
	if k == "" {
		k = "local:default"
	}
	s.accountConsumeMu.Lock()
	if s.inFlightAccountConsume == nil {
		s.inFlightAccountConsume = map[string]bool{}
	}
	if s.inFlightAccountConsume[k] {
		s.accountConsumeMu.Unlock()
		return nil, false
	}
	s.inFlightAccountConsume[k] = true
	s.accountConsumeMu.Unlock()
	var once sync.Once
	return func() {
		once.Do(func() {
			s.accountConsumeMu.Lock()
			delete(s.inFlightAccountConsume, k)
			s.accountConsumeMu.Unlock()
		})
	}, true
}

const archivedSessionRetention = 15 * time.Minute

func (s *NativeService) markSessionExplicitlyRemoved(ids ...string) {
	now := time.Now().UTC()
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.archivedSessions == nil {
		s.archivedSessions = map[string]time.Time{}
	}
	for id, at := range s.archivedSessions {
		if now.Sub(at) > archivedSessionRetention {
			delete(s.archivedSessions, id)
		}
	}
	for _, raw := range ids {
		if id := strings.TrimSpace(raw); id != "" {
			s.archivedSessions[id] = now
		}
	}
	if len(s.archivedSessions) > 512 {
		cutoff := now.Add(-time.Minute)
		for id, at := range s.archivedSessions {
			if at.Before(cutoff) {
				delete(s.archivedSessions, id)
			}
		}
	}
}

func (s *NativeService) explicitlyRemovedSessionsSnapshot(now time.Time) map[string]bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make(map[string]bool, len(s.archivedSessions))
	for id, at := range s.archivedSessions {
		if now.Sub(at) <= archivedSessionRetention {
			out[id] = true
		} else {
			delete(s.archivedSessions, id)
		}
	}
	return out
}

func (s *NativeService) recordFrameActivity(cache *cachedSession, frame NativeFrame) {
	cache.revision++
	cache.lastActivity = time.Now().UTC()
	cache.lastAccess = cache.lastActivity
	if frame.epoch != 0 {
		cache.liveEpoch = frame.epoch
	}
}

func clearForegroundTasks(cache *cachedSession, agentID string) {
	cache.tasks = maps.Clone(cache.tasks)
	for key, task := range cache.tasks {
		if taskAgentID(task) == agentID && task.Detached != nil && !*task.Detached {
			delete(cache.tasks, key)
		}
	}
}

func applyTaskFrameToCache(cache *cachedSession, frame NativeFrame) NativeFrame {
	agentID := firstNonEmpty(frame.AgentID, "main")
	previous := cache.tasks
	if previous == nil {
		cache.tasks = map[string]NativeTask{}
	} else {
		cache.tasks = maps.Clone(previous)
	}
	store := func(task NativeTask) NativeTask {
		if task.TaskID == "" {
			return task
		}
		task.SessionID = firstNonEmpty(task.SessionID, frame.SessionID)
		task.AgentID = firstNonEmpty(task.AgentID, agentID)
		task = preserveTaskDetached(task, previous[task.TaskID])
		cache.tasks[task.TaskID] = task
		return task
	}
	switch frame.Type {
	case "task.list":
		if cache.tasksKnown == nil {
			cache.tasksKnown = map[string]bool{}
		} else {
			cache.tasksKnown = maps.Clone(cache.tasksKnown)
		}
		cache.tasksKnown[agentID] = true
		for id, existing := range previous {
			if taskAgentID(existing) == agentID {
				delete(cache.tasks, id)
			}
		}
		frame.Tasks = slices.Clone(frame.Tasks)
		for i, task := range frame.Tasks {
			frame.Tasks[i] = store(task)
		}
	case "task":
		frame.Detached = store(frame.AsTask()).Detached
	}
	return frame
}

func sessionEffortNotSent(reason string) error {
	return &NativeError{Status: http.StatusUnprocessableEntity, Code: "SESSION_EFFORT_NOT_SENT", Message: reason + "，本次未发送"}
}

func (s *NativeService) checkSessionModel(ctx context.Context, model, effort string) error {
	if model == "" {
		if effort != "" {
			return errors.New("请先选择支持该思考程度的模型")
		}
		return nil
	}
	catalog, err := s.kap.Models(ctx)
	if err != nil {
		return errors.New("无法核对模型列表，请稍后重试")
	}
	for _, item := range catalog {
		if item.ID == model {
			if effort != "" && !slices.Contains(item.SupportEfforts, effort) {
				return errors.New("所选模型不支持该思考程度，请重新选择")
			}
			return nil
		}
	}
	return errors.New("交接模型不在可用模型列表中")
}

func (s *NativeService) confirmSessionEffort(ctx context.Context, id, model, effort string) error {
	if id == "" || id == "." || id == ".." || strings.ContainsAny(id, "/?#\\") {
		return errors.New("缺少有效的目标会话 ID")
	}
	path := "/sessions/" + url.PathEscape(id)
	read := func() (NativeSession, error) {
		raw, err := s.kap.Request(ctx, http.MethodGet, path, nil)
		if err != nil {
			return NativeSession{}, err
		}
		session, err := mapNativeSession(raw)
		if err != nil || session.ID != id {
			return NativeSession{}, errors.New("无法确认目标会话")
		}
		return session, nil
	}
	matches := func(session NativeSession) bool {
		return session.Model == model && session.AgentConfig != nil && session.AgentConfig.Thinking == effort
	}
	session, err := read()
	if err != nil || matches(session) {
		return err
	}
	raw, err := s.kap.Request(ctx, http.MethodPost, path+"/profile", map[string]any{
		"agent_config": map[string]string{"model": model, "thinking": effort},
	})
	if err != nil {
		return err
	}
	var profile struct {
		Session *NativeSession     `json:"session"`
		Agent   *NativeAgentConfig `json:"agent"`
	}
	unconfirmed := errors.New("目标会话未确认所选模型和思考程度，本次未发送")
	if len(raw) > 0 && json.Unmarshal(raw, &profile) != nil || profile.Session != nil && profile.Session.ID != id {
		return unconfirmed
	}
	if profile.Agent != nil && (profile.Session == nil || profile.Agent.Model != model || profile.Agent.Thinking != effort) {
		return unconfirmed
	}
	session, err = read()
	if err != nil {
		return err
	}
	// KAP 2.10 only returns the applied agent settings in the profile response.
	if session.AgentConfig == nil && session.Model == "" && profile.Agent != nil {
		return nil
	}
	if !matches(session) {
		return unconfirmed
	}
	return nil
}

func (s *NativeService) createSession(ctx context.Context, input map[string]any) (NativeSession, error) {
	cwd := stringInput(input, "cwd")
	if cwd == "" {
		cwd = s.cwd
	}
	body := map[string]any{"metadata": map[string]any{"cwd": cwd}}
	if effort := stringInput(input, "thinking"); effort != "" {
		body["agent_config"] = map[string]string{"model": stringInput(input, "model"), "thinking": effort}
	}
	if title := stringInput(input, "title"); title != "" {
		body["title"] = title
	}
	raw, err := s.kap.Request(ctx, http.MethodPost, "/sessions", body)
	if err != nil {
		return NativeSession{}, err
	}
	s.wakeAutomation()
	return mapNativeSession(raw)
}

const promptReplayWindow = 2 * time.Minute
const inlineImageLimit = 1 << 20

type promptKey struct {
	sessionID string
	messageID string
}

type promptReceipt struct {
	digest  [sha256.Size]byte
	done    chan struct{}
	expires time.Time
	err     error
}

func (s *NativeService) sendSessionPrompt(ctx context.Context, input map[string]any) (any, error) {
	id := stringInput(input, "id")
	result := map[string]any{"sessionId": id}
	value, keyed := input["clientMessageId"]
	if !keyed {
		_, err := s.sendPrompt(ctx, input)
		return result, err
	}
	messageID, valid := value.(string)
	if !valid || strings.TrimSpace(messageID) == "" || len(messageID) > 128 {
		return nil, errors.New("消息去重标识无效")
	}
	encoded, err := json.Marshal(input)
	if err != nil {
		return nil, err
	}
	key := promptKey{sessionID: id, messageID: messageID}
	digest := sha256.Sum256(encoded)
	entry := &promptReceipt{digest: digest, done: make(chan struct{})}
	now := time.Now()
	s.promptMu.Lock()
	for candidate, receipt := range s.prompts {
		if !receipt.expires.IsZero() && !receipt.expires.After(now) {
			delete(s.prompts, candidate)
		}
	}
	if existing := s.prompts[key]; existing != nil {
		s.promptMu.Unlock()
		if existing.digest != digest {
			return nil, errors.New("同一消息标识不能用于不同内容")
		}
		select {
		case <-existing.done:
			return result, existing.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	if len(s.prompts) >= 1024 {
		s.promptMu.Unlock()
		return nil, errors.New("近期消息过多，请稍后再试")
	}
	if s.prompts == nil {
		s.prompts = make(map[promptKey]*promptReceipt)
	}
	s.prompts[key] = entry
	s.promptMu.Unlock()

	_, err = s.sendPrompt(ctx, input)
	var transport *kapTransportError
	var native *NativeError
	uncertain := errors.As(err, &transport) && transport.sent || errors.As(err, &native) && native.Status >= 500
	s.promptMu.Lock()
	entry.err = err
	if err == nil || uncertain {
		entry.expires = time.Now().Add(promptReplayWindow)
	} else {
		delete(s.prompts, key)
	}
	close(entry.done)
	s.promptMu.Unlock()
	return result, err
}

func inlineImagePart(value map[string]any, remaining int) (map[string]any, int, error) {
	data := stringInput(value, "data")
	mediaType := stringInput(value, "mediaType")
	switch mediaType {
	case "image/png", "image/jpeg", "image/gif", "image/webp", "image/bmp":
	default:
		return nil, 0, errors.New("附件图片格式不受支持")
	}
	if data == "" || len(data) > base64.StdEncoding.EncodedLen(remaining) {
		return nil, 0, errors.New("剪贴板图片合计不能超过 1 MiB，请保存为文件后添加")
	}
	decoded, err := base64.StdEncoding.Strict().DecodeString(data)
	if err != nil || len(decoded) > remaining || http.DetectContentType(decoded) != mediaType {
		return nil, 0, errors.New("附件图片内容无效或超过大小限制")
	}
	name := stringInput(value, "name")
	if name == "" || len(name) > 255 || strings.ContainsAny(name, "/\\") {
		return nil, 0, errors.New("附件文件名无效")
	}
	part := map[string]any{"type": "image", "name": name, "source": map[string]string{"kind": "base64", "media_type": mediaType, "data": data}}
	return part, len(decoded), nil
}

func (s *NativeService) sendPrompt(ctx context.Context, input map[string]any) (any, error) {
	id, text := stringInput(input, "id"), stringInput(input, "text")
	attachments, _ := input["attachments"].([]any)
	if id == "" || text == "" && len(attachments) == 0 {
		return nil, errors.New("会话 ID 和消息内容不能为空")
	}
	if len(attachments) > 16 {
		return nil, errors.New("一次最多添加 16 个附件")
	}
	content := []any{}
	if text != "" {
		content = append(content, map[string]string{"type": "text", "text": text})
	}
	remaining := inlineImageLimit
	for _, value := range attachments {
		if image, ok := value.(map[string]any); ok {
			part, size, err := inlineImagePart(image, remaining)
			if err != nil {
				return nil, err
			}
			remaining -= size
			content = append(content, part)
			continue
		}
		path, ok := value.(string)
		if !ok || !filepath.IsAbs(path) {
			return nil, errors.New("附件必须是本机文件的绝对路径")
		}
		info, err := os.Stat(path)
		if err != nil || !info.Mode().IsRegular() {
			return nil, errors.New("附件文件已不存在或无法读取")
		}
		kind := "file"
		switch strings.ToLower(filepath.Ext(path)) {
		case ".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp":
			kind = "image"
		case ".mp4", ".webm", ".mov":
			kind = "video"
		}
		part := map[string]any{"type": kind, "name": info.Name()}
		if kind == "file" {
			part["path"] = path
		} else {
			part["source"] = map[string]string{"kind": "path", "path": path}
		}
		content = append(content, part)
	}
	mode := stringInput(input, "mode")
	if mode == "" {
		mode = "normal"
	}
	if mode != "normal" && mode != "plan" && mode != "tower" && mode != "inherit" {
		return nil, errors.New("发送模式无效")
	}
	body := map[string]any{"content": content}
	if permission := stringInput(input, "permissionMode"); permission != "" {
		if permission != "manual" && permission != "auto" && permission != "yolo" {
			return nil, errors.New("权限模式无效")
		}
		body["permission_mode"] = permission
	}
	if mode != "inherit" {
		body["plan_mode"] = mode == "plan"
		body["tower_mode"] = mode == "tower"
	}
	if model := stringInput(input, "model"); model != "" {
		body["model"] = model
	}
	if thinking := stringInput(input, "thinking"); thinking != "" {
		body["thinking"] = thinking
	}
	sentAt := time.Now().UTC()
	s.touchSession(id)
	raw, err := s.kap.Request(ctx, http.MethodPost, "/sessions/"+id+"/prompts", body)
	if err == nil {
		s.noteUserMessage(ctx, id, sentAt)
	}
	if err == nil {
		// The turn/prompt identity the official answer carries lets the relay
		// bind its continuation to the exact turn instead of guessing from the
		// transcript; passing it through costs nothing and keeps backward
		// compatibility for callers that ignore it.
		if ids := passthroughTurnIdentifier(raw); ids != nil {
			return ids, nil
		}
	}
	return rawAsAny(raw), err
}

func (s *NativeService) reply(ctx context.Context, input map[string]any) (any, error) {
	id, interaction := stringInput(input, "id"), stringInput(input, "interactionId")
	if id == "" || interaction == "" {
		return nil, errors.New("缺少会话或交互 ID")
	}
	value := input["value"]
	var body map[string]any
	if decision, ok := value.(string); ok {
		normalized, err := approvalDecision(decision)
		if err != nil {
			return nil, err
		}
		body = map[string]any{"kind": "approval", "decision": normalized}
	} else if object, ok := value.(map[string]any); ok {
		if decision, ok := object["decision"].(string); ok {
			normalized, err := approvalDecision(decision)
			if err != nil {
				return nil, err
			}
			body = map[string]any{"kind": "approval", "decision": normalized}
			if label, ok := object["selectedLabel"].(string); ok {
				body["selected_label"] = label
			}
			if feedback, ok := object["feedback"].(string); ok {
				body["feedback"] = feedback
			}
		} else if _, ok := object["answers"]; ok {
			body = map[string]any{"kind": "question", "answers": object["answers"]}
		} else if dismissed, _ := object["dismissed"].(bool); dismissed {
			body = map[string]any{"kind": "question", "dismissed": true}
		}
	}
	if body == nil {
		return nil, errors.New("审批或提问回复格式无效")
	}
	var callCtx context.Context = ctx
	var approvalDeadline time.Time
	if deadline, hasDeadline, err := parseApprovalDeadline(input["expiresAt"]); err != nil {
		return nil, &NativeError{Code: "INVALID_EXPIRES_AT", Message: "审批截止时间格式无效", Status: http.StatusBadRequest}
	} else if hasDeadline {
		if !time.Now().Before(deadline) {
			return nil, &NativeError{Code: "APPROVAL_EXPIRED", Message: "临时授权已过期，已拒绝提交审批", Status: http.StatusConflict}
		}
		approvalDeadline = deadline
		// The deadline travels with the request context, so the approval cannot
		// be submitted after it has passed even when the KAP call hangs or
		// retries: the client enforces the expiry, not just the server.
		var cancel context.CancelFunc
		callCtx, cancel = context.WithDeadline(ctx, deadline)
		defer cancel()
	}

	expectedEpoch := intInput(input, "bindingEpoch", 0)
	if expectedEpoch <= 0 {
		expectedEpoch = intInput(input, "expectedBindingEpoch", 0)
	}
	expectedTurnID := firstNonEmpty(stringInput(input, "turnId"), stringInput(input, "expectedTurnId"))
	expectedModel := firstNonEmpty(stringInput(input, "model"), stringInput(input, "expectedModel"))
	expectedUserID := firstNonEmpty(stringInput(input, "expectedSourceUserId"), stringInput(input, "expectedUserId"))
	_, hasSourceWS := input["expectedSourceWorkspaceId"]
	_, hasPlainWS := input["expectedWorkspaceId"]
	hasExpectedWorkspace := hasSourceWS || hasPlainWS
	expectedWorkspaceID := stringInput(input, "expectedSourceWorkspaceId")
	if !hasSourceWS && hasPlainWS {
		expectedWorkspaceID = stringInput(input, "expectedWorkspaceId")
	}
	hasExplicitGuard := expectedEpoch > 0 || expectedTurnID != "" || expectedModel != "" || expectedUserID != "" || hasExpectedWorkspace

	if s.db != nil {
		scopeState, scopeOK, _ := s.loadBindingScopeState(callCtx, s.configScopeID())
		if hasExplicitGuard || (scopeOK && strings.TrimSpace(scopeState.Principal.UserID) != "") {
			s.switchMu.RLock()
			defer s.switchMu.RUnlock()
			if s.isAutomationPausedForSwitch() {
				return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "账号切换仍在进行中，原审批授权已失效", Status: http.StatusConflict}
			}
			liveBinding, liveOK, liveErr := s.resolveLivePrincipalBinding(callCtx)
			if liveErr != nil {
				return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "无法核实当前账号绑定，原审批授权已失效", Status: http.StatusConflict}
			}
			if expectedEpoch > 0 && liveBinding.BindingEpoch != uint64(expectedEpoch) {
				return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "账号绑定周期已变化，请刷新审批后再试", Status: http.StatusConflict}
			}
			if expectedUserID != "" && strings.TrimSpace(liveBinding.UserID) != expectedUserID {
				return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "当前账号身份已变化，原审批授权已失效", Status: http.StatusConflict}
			}
			if hasExpectedWorkspace && strings.TrimSpace(liveBinding.WorkspaceID) != expectedWorkspaceID {
				return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "当前工作区身份已变化，原审批授权已失效", Status: http.StatusConflict}
			}
			if scopeOK && strings.TrimSpace(scopeState.Principal.UserID) != "" && (!liveOK || !SameExecutionBinding(scopeState.Principal, liveBinding)) {
				return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "当前账号执行绑定已变化，请刷新审批后再试", Status: http.StatusConflict}
			}
			if hasExplicitGuard {
				view, viewErr := s.sessionView(callCtx, id)
				if viewErr != nil {
					return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "无法读取会话最新状态，原审批授权已失效", Status: http.StatusConflict}
				}
				if sessionIsArchivedOrDone(view.Session) {
					return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "会话已归档或结束，原审批授权已失效", Status: http.StatusConflict}
				}
				snap, hasSnap := s.automationSnapshot(id)
				if !hasSnap || !snap.goalKnown || goalBlocksAutomation(snap.goal) {
					return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "Goal 状态不可用或已达到硬预算，已拒绝提交审批", Status: http.StatusConflict}
				}
				if expectedModel != "" {
					sessionModel := strings.TrimSpace(view.Session.Model)
					if view.Session.AgentConfig != nil && strings.TrimSpace(view.Session.AgentConfig.Model) != "" {
						sessionModel = strings.TrimSpace(view.Session.AgentConfig.Model)
					}
					if view.Agent != nil && strings.TrimSpace(view.Agent.Model) != "" {
						sessionModel = strings.TrimSpace(view.Agent.Model)
					}
					if sessionModel == "" {
						sessionModel = s.readActiveManagedModel(callCtx, "")
					}
					if sessionModel != expectedModel {
						return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "会话模型已变化，原审批授权已失效", Status: http.StatusConflict}
					}
				}
				interactionPending := false
				interactionTurnID := ""
				for _, ap := range view.Approvals {
					if ap.ID == interaction {
						interactionPending = true
						break
					}
				}
				s.mu.Lock()
				if cached, ok := s.cache[id]; ok {
					if inter, found := cached.interactions[interaction]; found && inter.Status != "ended" {
						interactionPending = true
						interactionTurnID = strings.TrimSpace(inter.turnID)
					}
					for _, turn := range cached.turns {
						if terminalTurn(turn) {
							continue
						}
						for _, item := range turn.Items {
							if item.InteractionID == interaction && item.Status != "ended" {
								interactionPending = true
								if interactionTurnID == "" {
									interactionTurnID = strings.TrimSpace(turn.TurnID)
								}
							}
						}
					}
				}
				s.mu.Unlock()
				if !interactionPending {
					return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "该审批交互已失效或已处理，请刷新会话后再试", Status: http.StatusConflict}
				}
				if expectedTurnID != "" {
					if interactionTurnID != "" {
						if interactionTurnID != expectedTurnID {
							return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "审批所属回合已变化，请刷新会话后再试", Status: http.StatusConflict}
						}
					} else if len(view.Turns) > 0 && view.Turns[len(view.Turns)-1].TurnID != expectedTurnID {
						return nil, &NativeError{Code: "CONFIRMATION_STALE", Message: "会话当前回合已变化，请刷新会话后再试", Status: http.StatusConflict}
					}
				}
			}
		}
	}

	s.touchSession(id)
	raw, err := s.kap.Request(callCtx, http.MethodPost, "/sessions/"+url.PathEscape(id)+"/interactions/"+url.PathEscape(interaction), body)
	if err != nil && !approvalDeadline.IsZero() {
		if deadlineErr := classifyApprovalDeadlineFailure(ctx, callCtx, err); deadlineErr != nil {
			return nil, deadlineErr
		}
	}
	return rawAsAny(raw), err
}

// classifyApprovalDeadlineFailure maps an approval POST failure that raced the
// pass deadline onto the two distinct outcomes a caller must not confuse:
//
//   - the deadline fired before the request ever left (determined unsent: the
//     pre-send checks in sendWithPrefix/requestWithPrefix, an unsent dial
//     failure, or the retry gate refusing a second POST) — 409
//     APPROVAL_EXPIRED, the approval was not submitted;
//   - the request may already be at the official service and the deadline
//     fired while waiting for the answer — 504 APPROVAL_OUTCOME_UNKNOWN,
//     because the server may still have accepted the approval. The caller must
//     re-check the session state and must never claim "submission refused".
//
// A parent-context cancellation (the caller's own timeout, not the approval
// deadline) is left untouched so it reports as the ordinary cancellation.
func classifyApprovalDeadlineFailure(parent, callCtx context.Context, err error) error {
	if parent.Err() != nil {
		// The caller's own context ended first: report that, not an approval
		// expiry the caller did not observe.
		return nil
	}
	deadlineTriggered := callCtx.Err() != nil || errors.Is(err, context.DeadlineExceeded) || isContextDeadlineCanceled(err)
	if !deadlineTriggered {
		return nil
	}
	// The retry gate returns the bare context error when it refuses a second
	// POST after the deadline; a dial failure after the deadline fired is
	// equally determined-unsent. Anything the transport marks `sent` leaves the
	// outcome unknown.
	if kapRequestWasSent(err) {
		return &NativeError{
			Code:    "APPROVAL_OUTCOME_UNKNOWN",
			Message: "审批请求已发出，但未在授权时限内收到结果，结果未知；请核对会话实际状态后再操作，切勿假称审批已拒绝提交",
			Status:  http.StatusGatewayTimeout,
		}
	}
	return &NativeError{Code: "APPROVAL_EXPIRED", Message: "临时授权已过期，已拒绝提交审批", Status: http.StatusConflict}
}

// isContextDeadlineCanceled recognizes the transport-layer spelling of an
// expired request context that net/http answers with.
func isContextDeadlineCanceled(err error) bool {
	var urlErr *url.Error
	if !errors.As(err, &urlErr) {
		return false
	}
	return strings.Contains(strings.ToLower(urlErr.Error()), "context deadline exceeded")
}

func parseApprovalDeadline(raw any) (time.Time, bool, error) {
	if raw == nil {
		return time.Time{}, false, nil
	}
	switch typed := raw.(type) {
	case string:
		trimmed := strings.TrimSpace(typed)
		if trimmed == "" {
			return time.Time{}, false, nil
		}
		if parsed, err := time.Parse(time.RFC3339Nano, trimmed); err == nil {
			return parsed, true, nil
		}
		if parsed, err := time.Parse(time.RFC3339, trimmed); err == nil {
			return parsed, true, nil
		}
		return time.Time{}, true, errors.New("invalid rfc3339 deadline")
	case float64:
		if typed <= 0 || typed != typed {
			return time.Time{}, true, errors.New("invalid numeric deadline")
		}
		if typed >= 1e11 {
			return time.UnixMilli(int64(typed)), true, nil
		}
		return time.Unix(int64(typed), 0), true, nil
	case int64:
		if typed <= 0 {
			return time.Time{}, true, errors.New("invalid int64 deadline")
		}
		if typed >= 1e11 {
			return time.UnixMilli(typed), true, nil
		}
		return time.Unix(typed, 0), true, nil
	case int:
		if typed <= 0 {
			return time.Time{}, true, errors.New("invalid int deadline")
		}
		if int64(typed) >= 1e11 {
			return time.UnixMilli(int64(typed)), true, nil
		}
		return time.Unix(int64(typed), 0), true, nil
	case json.Number:
		if v, err := typed.Int64(); err == nil {
			if v <= 0 {
				return time.Time{}, true, errors.New("invalid number deadline")
			}
			if v >= 1e11 {
				return time.UnixMilli(v), true, nil
			}
			return time.Unix(v, 0), true, nil
		}
		return time.Time{}, true, errors.New("invalid number deadline")
	default:
		return time.Time{}, true, errors.New("unsupported deadline type")
	}
}

// approvalDecision accepts only the three documented decisions. An unknown
// string must never fall through to "approved": that would turn a typo or a
// stale client into an automatic approval.
func approvalDecision(value string) (string, error) {
	switch strings.TrimSpace(value) {
	case "approved", "rejected", "cancelled":
		return strings.TrimSpace(value), nil
	default:
		return "", fmt.Errorf("未知的审批决定 %q，只接受 approved、rejected 或 cancelled", value)
	}
}

func (s *NativeService) handoff(ctx context.Context, input map[string]any) (map[string]any, error) {
	id := stringInput(input, "targetId")
	switch stringInput(input, "mode") {
	case "":
		if id == "" {
			input["mode"] = "plan"
		} else {
			input["mode"] = "inherit"
		}
	case "inherit":
		if id == "" {
			return nil, errors.New("仅已有会话可以保留原模式")
		}
	case "normal", "plan", "tower":
	default:
		return nil, errors.New("交接模式无效")
	}
	created := id == ""
	if created {
		effort := stringInput(input, "thinking")
		cwd, model, title, err := s.handoffNewSession(ctx, input)
		if err != nil {
			if effort != "" {
				return nil, sessionEffortNotSent(err.Error())
			}
			return nil, err
		}
		session, err := s.createSession(ctx, map[string]any{"title": title, "cwd": cwd, "model": model, "thinking": effort})
		if err != nil {
			return nil, err
		}
		id = session.ID
		if effort != "" {
			if err := s.confirmSessionEffort(ctx, id, model, effort); err != nil {
				return nil, sessionEffortNotSent("无法确认所选模型和思考程度")
			}
		}
	} else {
		delete(input, "model")
		delete(input, "thinking")
	}
	input["id"] = id
	sent := map[string]any{"sessionId": id, "created": created}
	if sendValue, sendErr := s.sendPrompt(ctx, input); sendErr != nil {
		return nil, sendErr
	} else if ids, ok := sendValue.(map[string]any); ok && len(ids) > 0 {
		// Forward the turn identity the prompt send extracted; handoff.commit
		// callers get the same binding without a second transcript read.
		for key, value := range ids {
			sent[key] = value
		}
	}
	return sent, nil
}

// handoffNewSession validates what a handoff may choose for a new session. The
// directory must be an existing directory, the model must be in the official
// catalog, and the title is bounded; an existing target ignores all three, so a
// bad value is only an error when it would actually be used.
func (s *NativeService) handoffNewSession(ctx context.Context, input map[string]any) (cwd, model, title string, err error) {
	if stringInput(input, "targetId") != "" {
		return "", "", "", nil
	}
	title = stringInput(input, "title")
	if len([]rune(title)) > 120 {
		return "", "", "", errors.New("交接标题不超过 120 个字符")
	}
	cwd = stringInput(input, "cwd")
	model = stringInput(input, "model")
	if cwd == "" {
		cwd = s.cwd
	} else {
		if !filepath.IsAbs(cwd) {
			return "", "", "", errors.New("交接目录必须是绝对路径")
		}
		info, statErr := os.Stat(cwd)
		if statErr != nil || !info.IsDir() {
			return "", "", "", errors.New("交接目录不存在或不是目录")
		}
		cwd = filepath.Clean(cwd)
	}
	if err := s.checkSessionModel(ctx, model, stringInput(input, "thinking")); err != nil {
		return "", "", "", err
	}
	if title == "" {
		title = "规划交接"
	}
	return cwd, model, title, nil
}

// passthroughTurnIdentifier augments a KAP answer with the normalized
// turn/prompt/request identity fields the relay layer binds continuations
// with. The original answer map is copied and the canonical names are added —
// nothing the official service returned is dropped or overwritten, so legacy
// consumers (the scheduler's user_message_id receipt, for instance) keep
// reading the exact fields they always did.
func passthroughTurnIdentifier(raw json.RawMessage) map[string]any {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var decoded map[string]any
	if err := json.Unmarshal(raw, &decoded); err != nil || decoded == nil {
		return nil
	}
	extracted := map[string]any{}
	for _, group := range []struct {
		out string
		in  []string
	}{
		{"turnId", []string{"turnId", "turn_id"}},
		{"promptId", []string{"promptId", "prompt_id"}},
		{"requestId", []string{"requestId", "request_id"}},
	} {
		for _, key := range group.in {
			if text := decodedString(decoded, key); text != "" {
				extracted[group.out] = text
				break
			}
		}
	}
	if len(extracted) == 0 {
		return decoded
	}
	augmented := make(map[string]any, len(decoded)+len(extracted))
	for key, value := range decoded {
		augmented[key] = value
	}
	for key, value := range extracted {
		augmented[key] = value
	}
	return augmented
}

func decodedString(decoded map[string]any, key string) string {
	text, _ := decoded[key].(string)
	return strings.TrimSpace(text)
}

// currentDefaultModel reads the default model targeted by patch under the
// caller's configSaveMu lock: root default_model/defaultModel/model by default,
// or secondary_model when the patch updates secondary_model without a root key.
func (s *NativeService) currentDefaultModel(ctx context.Context, patch map[string]any) (string, error) {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/config", nil)
	if err != nil {
		return "", err
	}
	var parsed map[string]any
	if json.Unmarshal(raw, &parsed) != nil {
		return "", nil
	}
	_, hasRootDefault := patch["default_model"]
	if !hasRootDefault {
		_, hasRootDefault = patch["defaultModel"]
	}
	if !hasRootDefault {
		_, hasRootDefault = patch["model"]
	}
	_, targetsSecondary := patch["secondary_model"]
	if targetsSecondary && !hasRootDefault {
		if secondary, ok := parsed["secondary_model"].(map[string]any); ok {
			for _, key := range []string{"defaultModel", "default_model", "model"} {
				if text := decodedString(secondary, key); text != "" {
					return text, nil
				}
			}
		}
	}
	for _, key := range []string{"default_model", "defaultModel", "model"} {
		if text := decodedString(parsed, key); text != "" {
			return text, nil
		}
	}
	return "", nil
}

func modelOrNone(model string) string {
	if strings.TrimSpace(model) == "" {
		return "空"
	}
	return strings.TrimSpace(model)
}

type limitedBuffer struct {
	buf       bytes.Buffer
	limit     int
	truncated bool
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	if b.limit <= 0 {
		b.truncated = true
		return len(p), nil
	}
	remain := b.limit - b.buf.Len()
	if remain <= 0 {
		b.truncated = true
		return len(p), nil
	}
	if len(p) > remain {
		b.buf.Write(p[:remain])
		b.truncated = true
		return len(p), nil
	}
	return b.buf.Write(p)
}

func runGitCapped(ctx context.Context, binary, cwd string, config []string, limit int, args ...string) (string, bool, error) {
	cmd := platform.GitReadCommand(ctx, binary, append(append([]string{"-C", cwd}, config...), args...)...)
	out := &limitedBuffer{limit: limit}
	cmd.Stdout = out
	err := platform.RunGit(cmd)
	return out.buf.String(), out.truncated, err
}

func truncateUTF8(text string, maxBytes int) (string, bool) {
	if maxBytes <= 0 || len(text) <= maxBytes {
		return text, false
	}
	end := maxBytes
	for end > 0 && !utf8.ValidString(text[:end]) {
		end--
	}
	return strings.TrimRight(text[:end], "\r\n") + "\n…（内容已按长度上限截断）", true
}

func (s *NativeService) sessionDiff(ctx context.Context, id string) (any, error) {
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	raw, err := s.kap.Request(ctx, http.MethodGet, "/sessions/"+url.PathEscape(id), nil)
	if err != nil {
		return nil, err
	}
	session, err := mapNativeSession(raw)
	if err != nil {
		return nil, err
	}
	cwd := strings.TrimSpace(session.CWD)
	unavailable := func(reason string) map[string]any {
		return map[string]any{
			"sessionId": id,
			"title":     session.Title,
			"cwd":       cwd,
			"available": false,
			"clean":     false,
			"status":    "",
			"diff":      "",
			"truncated": false,
			"reason":    reason,
		}
	}
	if cwd == "" || !filepath.IsAbs(cwd) {
		return unavailable("该会话没有记录本地工作目录，无法读取 Git Diff。"), nil
	}
	info, err := os.Stat(cwd)
	if err != nil || !info.IsDir() {
		return unavailable("该会话的工作目录不存在，无法读取 Git Diff。"), nil
	}
	gitCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	binary := platform.GitExecutable()
	inside, _, insideErr := runGitCapped(gitCtx, binary, cwd, nil, 256, "rev-parse", "--is-inside-work-tree")
	if insideErr != nil || strings.TrimSpace(inside) != "true" {
		return unavailable("该会话工作目录不是 Git 仓库，无法读取工作区 Diff。"), nil
	}
	config, configErr := platform.GitWorktreeReadArgs(gitCtx, binary, cwd)
	if configErr != nil {
		return unavailable(configErr.Error()), nil
	}
	// Keep gitlink changes visible without entering child repositories whose
	// local filters were not part of the parent configuration check.
	statusRaw, statusCap, statusErr := runGitCapped(gitCtx, binary, cwd, config, 16<<10, "status", "--short", "--ignore-submodules=dirty", "--untracked-files=normal")
	if statusErr != nil {
		return unavailable("无法读取 Git 工作区状态，请确认 Git 仓库可访问。"), nil
	}
	var diffRaw string
	var diffCap bool
	if _, _, headErr := runGitCapped(gitCtx, binary, cwd, config, 256, "rev-parse", "--verify", "HEAD"); headErr == nil {
		var diffErr error
		diffRaw, diffCap, diffErr = runGitCapped(gitCtx, binary, cwd, config, 64<<10, "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty", "HEAD")
		if diffErr != nil {
			return unavailable("读取 Git Diff 失败，请确认工作区可访问。"), nil
		}
	} else {
		staged, stagedCap, stagedErr := runGitCapped(gitCtx, binary, cwd, config, 32<<10, "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty", "--cached")
		unstaged, unstagedCap, unstagedErr := runGitCapped(gitCtx, binary, cwd, config, 32<<10, "diff", "--no-color", "--no-ext-diff", "--no-textconv", "--ignore-submodules=dirty")
		if stagedErr != nil || unstagedErr != nil {
			return unavailable("无法读取未提交仓库的 Git Diff，请确认工作区可访问。"), nil
		}
		diffCap = stagedCap || unstagedCap
		parts := []string{}
		if strings.TrimSpace(staged) != "" {
			parts = append(parts, strings.TrimSpace(staged))
		}
		if strings.TrimSpace(unstaged) != "" {
			parts = append(parts, strings.TrimSpace(unstaged))
		}
		diffRaw = strings.Join(parts, "\n")
	}
	status, statusCut := truncateUTF8(strings.TrimSpace(redact.Text(statusRaw)), 4000)
	diff, diffCut := truncateUTF8(strings.TrimSpace(redact.Text(diffRaw)), 20000)
	clean := status == "" && diff == ""
	reason := ""
	if clean {
		reason = "当前工作区没有未提交的 Git 变更。"
	}
	return map[string]any{
		"sessionId": id,
		"title":     session.Title,
		"cwd":       cwd,
		"available": true,
		"clean":     clean,
		"status":    status,
		"diff":      diff,
		"truncated": statusCap || diffCap || statusCut || diffCut,
		"reason":    reason,
	}, nil
}

func (s *NativeService) manualCompactSession(ctx context.Context, input map[string]any) (any, error) {
	id := strings.TrimSpace(stringInput(input, "id"))
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	expectedRevision := strings.TrimSpace(stringInput(input, "expectedContextRevision"))
	expectedEpoch := intInput(input, "expectedBindingEpoch", 0)

	// Strict lock order: switchMu -> accountMu -> automationMu -> compactionMu -> idleStateMu -> mu.
	s.switchMu.RLock()
	defer s.switchMu.RUnlock()

	if s.isSafe() {
		return nil, errors.New("安全模式下不执行手动压缩")
	}
	if s.isAutomationPausedForSwitch() {
		return nil, errors.New("账号切换仍在进行中，请稍候再压缩")
	}

	now := time.Now().UTC()
	snap, exists, err := s.refreshAutomationSnapshot(ctx, id, now)
	if err != nil {
		return nil, err
	}
	if !exists {
		loaded, readErr := s.readSession(ctx, id)
		if readErr != nil {
			return nil, readErr
		}
		snap = snapshotFromCache(loaded)
		exists = true
	}
	if !exists || sessionIsArchivedOrDone(snap.session) {
		return nil, errors.New("会话不存在或已归档，无法手动压缩")
	}
	if compactionBlocked(snap, s.automationLive(ctx, snap)) {
		return nil, errors.New("会话正在运行或等待交互，暂不能手动压缩")
	}
	revision := contextRevision(snap)
	if expectedRevision != "" && revision != expectedRevision {
		return nil, &NativeError{
			Code:    "CONFIRMATION_STALE",
			Message: "会话上下文已变化，请刷新后重试",
			Status:  http.StatusConflict,
		}
	}
	liveBinding, _, _ := s.resolveLivePrincipalBinding(ctx)
	if expectedEpoch > 0 && uint64(expectedEpoch) != liveBinding.BindingEpoch {
		return nil, &NativeError{
			Code:    "CONFIRMATION_STALE",
			Message: "账号绑定状态已变化，请刷新后重试",
			Status:  http.StatusConflict,
		}
	}

	s.automationMu.Lock()
	if s.isSafe() || s.isAutomationPausedForSwitch() {
		s.automationMu.Unlock()
		return nil, errors.New("当前状态不允许执行手动压缩")
	}
	if latest, ok := s.automationSnapshot(id); ok {
		if latest.session.Busy || latest.session.MainTurnActive || pendingNativeInteraction(latest) || contextRevision(latest) != revision || sessionIsArchivedOrDone(latest.session) {
			s.automationMu.Unlock()
			return nil, errors.New("会话状态已变化，请刷新后重试")
		}
	}
	guardBytes, _ := json.Marshal(automationIntentGuard{
		Principal:        liveBinding,
		ExpectedRevision: revision,
		OriginKind:       "compaction",
	})
	intent, inserted, err := s.beginAutomationWithGuard(ctx, "compaction", id, revision, string(guardBytes), automationIntentReceipt{
		Origin:    "compaction",
		State:     "pending",
		Note:      "准备提交手动压缩",
		UpdatedAt: storage.SortableTime(now),
	}, now)
	s.automationMu.Unlock()
	if err != nil {
		return nil, err
	}
	if !inserted {
		return nil, errors.New("该会话已有正在进行中的压缩请求，请等待完成")
	}

	if err = s.WatchSessionInternal(id); err != nil {
		persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "failed", "无法订阅压缩完成事件："+err.Error(), "", time.Now().UTC())
		persistCancel()
		return nil, err
	}
	raw, err := s.kap.Request(ctx, http.MethodPost, "/sessions/"+url.PathEscape(id)+":compact", map[string]any{})
	persistCtx, persistCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer persistCancel()
	if err != nil {
		if isUncertainRecoveryError(err) || ctx.Err() != nil {
			note := "手动压缩请求结果未确认，结果 UNKNOWN，未自动重发：" + err.Error()
			_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "unknown", note, note, time.Now().UTC())
			return nil, err
		}
		note := "官方未接受手动压缩请求：" + err.Error()
		_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "failed", note, note, time.Now().UTC())
		return nil, err
	}
	_ = s.advanceCompaction(persistCtx, intent.ID, id, "pending", "acknowledged", "官方已接受手动压缩请求，等待完成事件", "已接受手动压缩请求，等待完成事件", time.Now().UTC())

	nowPersist := time.Now().UTC()
	s.idleStateMu.Lock()
	if record, loadErr := s.loadSessionKeepAlive(persistCtx, id); loadErr == nil {
		hadLease := record.Mode == IdleModeCount && strings.TrimSpace(record.LeaseID) != ""
		record.LeaseID = ""
		record.UntilAt = ""
		record.LastRequestAt = ""
		record.AnchorAt = ""
		record.AnchorSource = ""
		record.RetryAt = ""
		if hadLease || record.Mode == IdleModeCount {
			record.StoppedReason = "compacted"
			record.StoppedDetail = "已手动触发上下文压缩，原保活租约与缓存预热锚点已失效"
		}
		_ = s.saveSessionKeepAlive(persistCtx, record, nowPersist)
	}
	s.idleStateMu.Unlock()
	s.publishSessionKeepAliveUpdate(persistCtx, id, nowPersist)

	return map[string]any{
		"sessionId": id,
		"intentId":  intent.ID,
		"state":     "acknowledged",
		"compacted": true,
		"raw":       rawAsAny(raw),
	}, nil
}

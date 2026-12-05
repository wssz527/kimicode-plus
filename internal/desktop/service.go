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
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"enhancedkimi/internal/cache"
	"enhancedkimi/internal/credentials"
	"enhancedkimi/internal/httpx"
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

type cachedSession struct {
	session                 NativeSession
	turns                   []NativeTurn
	turnsKnown              bool
	turnsRevision           uint64
	interactions            map[string]NativeInteraction
	tasks                   map[string]NativeTask
	agent                   *NativeAgentState
	todos                   []NativeTodoItem
	notices                 []NativeNotice
	turnsError              string
	goal                    json.RawMessage
	goalKnown               bool
	revision                uint64
	interactionRevision     uint64
	liveInteractionsCurrent bool
	lastActivity            time.Time
}

type NativeService struct {
	db     *sql.DB
	kap    *KAPClient
	bus    *EventBus
	cwd    string
	safe   func() bool
	ctx    context.Context
	cancel context.CancelFunc

	mu                    sync.Mutex
	nextSessionViewSeq    uint64
	sessionViewSeq        map[string]uint64
	removedTurns          map[string]map[string]bool
	configSaveMu          sync.Mutex
	automationMu          sync.Mutex
	automationWake        chan struct{}
	featureMu             sync.Mutex
	cacheMu               sync.Mutex
	providerModelsSemOnce sync.Once
	providerModelsSem     chan struct{}
	publicModelCatalog    publicModelCatalog
	watchMu               sync.Mutex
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
	switchMu             sync.Mutex
	switchSeq            uint64
	switchPauseCount     int
	pendingSwitch        *pendingSwitchState
	addFlow              *AccountAddFlow
	writeAccountFileHook func(target string, data []byte) error
	cliDetector          func(ctx context.Context) bool
	hostPIDProvider      func() int
	// recoveryDiscovery tracks the last bounded cross-session 429 sweep so a
	// closed recovery page cannot trigger a session-list request storm.
	recoveryDiscoveryAt            time.Time
	recoveryDiscoveryLastStartedAt time.Time
	recoveryDiscovery              *recoveryDiscoveryState

	codeUsageEndpointOverride string

	idleStateMu     sync.Mutex
	idleMu          sync.Mutex
	idleInFlight    map[string]idleInFlightState
	idleConfigCache map[string]any
	idleConfigAt    time.Time
	idleVerifyPoll  time.Duration
	idleRetentionAt time.Time
	idleRetention   cache.Retention
	intentPrunedAt  time.Time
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
	service.quota = newQuotaService(service)
	if kap != nil {
		kap.SetOnReplayRejected(service.handleReplayRejected)
	}
	if _, err := db.ExecContext(ctx, `UPDATE automation_intents SET state='unknown',result='核心重启后无法确认原请求结果，不会自动重发',updated_at=? WHERE state IN ('pending','acknowledged') OR (kind='idle_keepalive' AND state='sent')`, storage.SortableTime(time.Now().UTC())); err != nil {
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
	s.cancel()
	// Release in-flight event long-polls first: they wait up to the client
	// timeout, and shutdown must not sit on that deadline.
	s.bus.Close()
	s.wg.Wait()
	s.kap.mu.Lock()
	if s.kap.socket != nil {
		_ = s.kap.socket.Close(1000, "shutdown")
		s.kap.socket = nil
	}
	s.kap.mu.Unlock()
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
	return s.WatchGen(kind, sessionID, agentID, taskID) != 0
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
	mainDropped := false
	for _, aid := range droppedAgents {
		if aid == "main" {
			mainDropped = true
			break
		}
	}
	s.watchMu.Unlock()
	s.watchOpMu.Unlock()
	if mainDropped && sid != "" {
		s.invalidateLiveInteractions(sid)
	}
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
		value, err := s.Action(r.Context(), r.PathValue("action"), payload)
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

func (s *NativeService) Action(ctx context.Context, action string, payload json.RawMessage) (any, error) {
	input := map[string]any{}
	if len(payload) > 0 && string(payload) != "null" {
		if err := json.Unmarshal(payload, &input); err != nil {
			return nil, errors.New("动作参数必须是对象")
		}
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
		return map[string]any{"items": sessions, "total": len(sessions)}, nil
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
		models, err := s.kap.Models(ctx)
		if err != nil {
			return nil, err
		}
		return map[string]any{"items": models, "total": len(models)}, nil
	case "sessions.create":
		return s.createSession(ctx, input)
	case "sessions.send":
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
		// The cache belongs to the session, not to this reader: another pane, a
		// plugin or automation may still be subscribed, and dropping it here would
		// make applyFrame discard every later frame for want of a cache entry.
		// Only a session nobody watches any more is dropped, and the next read
		// rebuilds it from the official record anyway.
		if !s.sessionHeld(id) {
			s.mu.Lock()
			delete(s.cache, id)
			s.mu.Unlock()
		}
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
	case "automation.get":
		return s.automationSettings(ctx)
	case "automation.set":
		return s.saveAutomationSettings(ctx, payload)
	case "keepalive.session.get":
		return s.sessionKeepAliveView(ctx, stringInput(input, "id"), time.Now().UTC())
	case "keepalive.session.set":
		return s.setSessionKeepAlive(ctx, input)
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
	messages := []NativeMessage{}
	for _, turn := range page.Turns {
		messages = append(messages, turnMessages(turn)...)
		if turn.Error != nil {
			messages = append(messages, NativeMessage{ID: turn.TurnID + "-error", TurnID: turn.TurnID, Role: "error", Text: turn.Error.Message, ErrorCode: turn.Error.Code})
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

func (s *NativeService) readSession(ctx context.Context, id string) (cachedSession, error) {
	raw, err := s.kap.Request(ctx, http.MethodGet, "/sessions/"+id, nil)
	if err != nil {
		return cachedSession{}, err
	}
	session, err := mapNativeSession(raw)
	if err != nil {
		return cachedSession{}, err
	}
	turns, err := s.nativeTurns(ctx, id, 50)
	if err != nil {
		return cachedSession{}, err
	}
	var goal json.RawMessage
	goalKnown := false
	if raw, goalErr := s.kap.Request(ctx, http.MethodGet, "/sessions/"+id+"/goal", nil); goalErr == nil {
		goalKnown = true
		if string(raw) != "null" {
			goal = raw
		}
	}
	return cachedSession{session: session, turns: turns, turnsKnown: true, goal: goal, goalKnown: goalKnown}, nil
}

// preserveLiveCacheFields carries live-stream-derived fields across HTTP
// cold-read writebacks because readSession only hydrates session/turns/goal.
func preserveLiveCacheFields(loaded *cachedSession, prev cachedSession, keepActiveInteractions bool) {
	loaded.interactionRevision = prev.interactionRevision
	loaded.liveInteractionsCurrent = prev.liveInteractionsCurrent
	if keepActiveInteractions {
		loaded.interactions = prev.interactions
	} else {
		loaded.interactions = retainEndedInteractions(prev.interactions)
	}
	loaded.tasks = prev.tasks
	loaded.agent = prev.agent
	loaded.todos = prev.todos
	loaded.notices = prev.notices
	loaded.turnsError = prev.turnsError
	loaded.turnsRevision = prev.turnsRevision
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

func (s *NativeService) sessionView(ctx context.Context, id string) (SessionView, error) {
	if id == "" {
		return SessionView{}, errors.New("缺少会话 ID")
	}
	s.mu.Lock()
	s.nextSessionViewSeq++
	mySeq := s.nextSessionViewSeq
	startCache := s.cache[id]
	startRevision := startCache.revision
	startTurnsRev := startCache.turnsRevision
	startInteractionRev := startCache.interactionRevision
	startPending := startCache.session.PendingInteraction
	startInterLen := len(startCache.interactions)
	s.mu.Unlock()
	loaded, err := s.readSession(ctx, id)
	if err != nil {
		return SessionView{}, err
	}
	held := s.mainAgentHeld(id)
	s.mu.Lock()
	previous, hasPrevious := s.cache[id]
	if s.sessionViewSeq[id] > mySeq {
		if hasPrevious {
			s.mu.Unlock()
			return sessionViewFromCache(previous), nil
		}
		loaded.turns = s.filterRemovedTurnsLocked(id, loaded.turns)
		s.mu.Unlock()
		return sessionViewFromCache(loaded), nil
	}
	if s.sessionViewSeq == nil {
		s.sessionViewSeq = map[string]uint64{}
	}
	s.sessionViewSeq[id] = mySeq
	removedTurns := s.removedTurns[id]
	if held && previous.revision != startRevision && (startRevision > 0 || previous.session.ID != "") {
		// Live WebSocket frames (turn.started/turn.ended/turns/interaction.*)
		// advanced the held session while readSession was in flight. Keep the
		// newer live state intact and only backfill fields live frames may not
		// have delivered yet (goal, or turns if still empty).
		changed := false
		if !previous.goalKnown && loaded.goalKnown {
			previous.goal = loaded.goal
			previous.goalKnown = true
			changed = true
		}
		if !previous.turnsKnown && len(previous.turns) == 0 && loaded.turnsKnown && len(loaded.turns) > 0 && previous.turnsError == "" {
			previous.turns = filterRemovedTurns(loaded.turns, removedTurns)
			previous.turnsKnown = true
			changed = true
		}
		if changed {
			s.cache[id] = previous
		}
		s.mu.Unlock()
		return sessionViewFromCache(previous), nil
	}
	loaded.revision = previous.revision + 1
	preserveLiveCacheFields(&loaded, previous, true)
	if len(removedTurns) > 0 {
		loaded.turns = filterRemovedTurns(loaded.turns, removedTurns)
	}
	if previous.turnsRevision != startTurnsRev && len(previous.turns) > 0 {
		seen := make(map[string]bool, len(loaded.turns))
		for _, turn := range loaded.turns {
			seen[turn.TurnID] = true
		}
		for _, turn := range previous.turns {
			if !seen[turn.TurnID] && !removedTurns[turn.TurnID] {
				loaded.turns = append(loaded.turns, turn)
				seen[turn.TurnID] = true
			}
		}
	}
	loaded.lastActivity = time.Now().UTC()
	liveInteractionAdvanced := previous.interactionRevision != startInteractionRev ||
		(previous.revision != startRevision && (previous.session.PendingInteraction != startPending || len(previous.interactions) != startInterLen))
	if liveInteractionAdvanced && held {
		// A live interaction frame landed while readSession was in flight and the
		// main agent stream is still held: keep both new pending interactions and
		// live transitions to "none" so an older HTTP snapshot cannot resurrect an
		// ended approval or erase a new one. If main was unwatched mid-flight,
		// fall through to the !held branch so known-ended interactions stay
		// filtered while any newer HTTP approval can still surface.
		loaded.liveInteractionsCurrent = true
		if previous.session.PendingInteraction != "" {
			loaded.session.PendingInteraction = previous.session.PendingInteraction
		}
	} else if loaded.session.PendingInteraction == "none" || loaded.session.PendingInteraction == "" {
		loaded.interactions = retainEndedInteractions(previous.interactions)
		if !held {
			loaded.liveInteractionsCurrent = false
		}
	} else if !held {
		loaded.liveInteractionsCurrent = false
		loaded.interactions = retainEndedInteractions(previous.interactions)
	}
	s.cache[id] = loaded
	s.mu.Unlock()
	if !hasPrevious || previous.session.UpdatedAt != loaded.session.UpdatedAt || previous.session.MainTurnActive != loaded.session.MainTurnActive {
		s.wakeAutomation()
	}
	return sessionViewFromCache(loaded), nil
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
		s.cache[id] = cachedSession{
			session:      NativeSession{ID: id},
			lastActivity: time.Now().UTC(),
		}
	}
	s.mu.Unlock()
	return !ok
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
		s.watchMu.Unlock()
		if createdCache && !s.sessionHeld(id) {
			s.mu.Lock()
			if cur, exists := s.cache[id]; exists && cur.revision == 0 {
				delete(s.cache, id)
			}
			s.mu.Unlock()
		}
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
	empty := s.watchRefs[id] == 0 && !s.internalWatches[id]
	dropMain := false
	for _, aid := range droppedAgents {
		if aid == "main" {
			dropMain = true
			break
		}
	}
	s.watchMu.Unlock()
	if released == 0 {
		return
	}
	if empty {
		s.kap.Unwatch(id)
		s.invalidateLiveInteractions(id)
	} else if len(droppedAgents) > 0 {
		s.kap.UnwatchAgents(id, droppedAgents)
		if dropMain {
			s.invalidateLiveInteractions(id)
		}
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
	s.watchMu.Unlock()
	if !held {
		return
	}
	if empty {
		s.kap.Unwatch(id)
		s.invalidateLiveInteractions(id)
	} else if dropMain {
		s.kap.UnwatchAgents(id, []string{"main"})
		s.invalidateLiveInteractions(id)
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
	task, err := s.kap.WatchTask(ctx, sid, aid, tid, sinceOffset, tailBytes)
	if err != nil {
		s.watchMu.Lock()
		if s.taskWatchRefs[key] <= 1 {
			delete(s.taskWatchRefs, key)
		} else {
			s.taskWatchRefs[key] -= 1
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
	s.internalWatches[id] = true
	s.watchMu.Unlock()
	if mainHeld {
		s.ensureSessionCache(id)
		return nil
	}
	if err := s.kap.Watch(id); err != nil {
		s.watchMu.Lock()
		delete(s.internalWatches, id)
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
	s.ensureSessionCache(id)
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
	if s.internalWatches[id] {
		return true
	}
	if agents := s.agentWatchRefs[id]; agents != nil && agents["main"] > 0 {
		return true
	}
	return false
}

func (s *NativeService) invalidateLiveInteractions(id string) {
	s.mu.Lock()
	if cur, ok := s.cache[id]; ok {
		cur.liveInteractionsCurrent = false
		cur.interactions = retainEndedInteractions(cur.interactions)
		s.cache[id] = cur
	}
	s.mu.Unlock()
}

func (s *NativeService) sessionTasks(ctx context.Context, sessionID, statusFilter string) (map[string]any, error) {
	id := strings.TrimSpace(sessionID)
	if id == "" {
		return nil, errors.New("缺少会话 ID")
	}
	s.mu.Lock()
	cached, hasCache := s.cache[id]
	var tasks []NativeTask
	if hasCache && len(cached.tasks) > 0 {
		tasks = sortedTasks(cached.tasks)
	}
	s.mu.Unlock()
	if len(tasks) == 0 {
		if legacy, err := s.kap.LegacySessionTasks(ctx, id, statusFilter); err == nil {
			tasks = legacy
		}
	}
	filter := strings.TrimSpace(statusFilter)
	if filter != "" && len(tasks) > 0 {
		filtered := make([]NativeTask, 0, len(tasks))
		for _, task := range tasks {
			if task.Status == filter {
				filtered = append(filtered, task)
			}
		}
		tasks = filtered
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
		return legacy, nil
	}
	return nil, wsErr
}

func sortedTasks(taskMap map[string]NativeTask) []NativeTask {
	if len(taskMap) == 0 {
		return nil
	}
	ids := make([]string, 0, len(taskMap))
	for id := range taskMap {
		ids = append(ids, id)
	}
	slices.Sort(ids)
	out := make([]NativeTask, 0, len(ids))
	for _, id := range ids {
		out = append(out, taskMap[id])
	}
	return out
}

func sessionViewFromCache(cache cachedSession) SessionView {
	messages := []NativeMessage{}
	turns := make([]NativeTurnMeta, 0, len(cache.turns))
	for index, turn := range cache.turns {
		current := turnMessages(turn)
		if index != len(cache.turns)-1 || !cache.session.MainTurnActive && !cache.session.Busy {
			for i := range current {
				current[i].Streaming = false
			}
		}
		messages = append(messages, current...)
		if turn.Error != nil {
			messages = append(messages, NativeMessage{ID: turn.TurnID + "-error", TurnID: turn.TurnID, Role: "error", Text: turn.Error.Message, ErrorCode: turn.Error.Code})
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
		})
	}
	hasActiveLive := hasActiveLiveInteractions(cache.interactions)
	suppressTurnApprovals := cache.session.PendingInteraction == "none" && !hasActiveLive
	var approvals []NativeApproval
	if suppressTurnApprovals {
		approvals = []NativeApproval{}
	} else {
		liveAuthoritative := cache.liveInteractionsCurrent
		approvals = turnApprovalsWithInteractions(cache.turns, cache.interactions, liveAuthoritative)
	}
	return SessionView{
		Session:    cache.session,
		Messages:   messages,
		Approvals:  approvals,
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
	messages := []NativeMessage{}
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
			message.Text = boundedText(item.Output, 20000)
			if item.Error != nil {
				message.Text = "错误：" + boundedText(item.Error, 4000)
			}
			if message.Text == "" {
				message.Text = "（" + item.Stage + "）"
			}
			message.ToolCalls = []NativeToolCall{toolCallFromItem(id, item)}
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

func toolCallFromItem(id string, item NativeItem) NativeToolCall {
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
	input, output := item.Input, item.Output
	if input == nil && item.InputText != "" {
		input = item.InputText
	}
	if item.Error != nil {
		output = item.Error
	}
	return NativeToolCall{
		ID:        id,
		Name:      item.Name,
		Status:    status,
		Input:     boundedToolValue(input),
		Output:    boundedToolValue(output),
		Duration:  item.Duration,
		StartedAt: item.StartedAt,
		EndedAt:   item.EndedAt,
		TaskID:    item.TaskID,
	}
}

func boundedToolValue(value any) any {
	const limit = 20000
	if text, ok := value.(string); ok {
		return boundedText(text, limit)
	}
	if data, err := json.Marshal(value); err == nil && len(data) > limit {
		return boundedText(string(data), limit)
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
			chunk := text[:cut]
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
	isSubagent := frame.AgentID != "" && frame.AgentID != "main"
	if isSubagent {
		s.mu.Lock()
		frameTurnID := frame.TurnID
		if frameTurnID == "" {
			frameTurnID = frame.Turn.TurnID
		}
		if frameTurnID != "" && s.isTurnRemovedLocked(frame.SessionID, frameTurnID) {
			s.mu.Unlock()
			return
		}
		if frame.Type == "task" || frame.Type == "task.list" {
			if cache, ok := s.cache[frame.SessionID]; ok {
				applyTaskFrameToCache(&cache, frame)
				cache.revision++
				cache.lastActivity = time.Now().UTC()
				s.cache[frame.SessionID] = cache
				s.bus.Publish("session:"+frame.SessionID, sessionViewFromCache(cache))
			}
		}
		s.publishActivity(frame)
		s.mu.Unlock()
		return
	}
	s.mu.Lock()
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
	if ok {
		cache.revision++
		cache.lastActivity = time.Now().UTC()
		switch frame.Type {
		case "turns":
			cache.turns = s.filterRemovedTurnsLocked(frame.SessionID, frame.Turns)
			cache.turnsKnown = true
			cache.turnsRevision++
			cache.turnsError = ""
		case "turns.failed":
			cache.turnsError = frame.Msg
			if cache.turnsError == "" {
				cache.turnsError = fmt.Sprintf("会话内容加载失败（%d）", frame.CodeInt())
			}
		case "turn.started", "turn.ended":
			cache.turns = slices.Clone(cache.turns)
			cache.turnsKnown = true
			cache.turnsRevision++
			found := false
			for index := range cache.turns {
				if cache.turns[index].TurnID == frame.Turn.TurnID {
					updated := frame.Turn
					if len(updated.Items) == 0 {
						updated.Items = cache.turns[index].Items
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
					cache.turns[index] = updated
					found = true
					break
				}
			}
			if !found {
				cache.turns = append(cache.turns, frame.Turn)
			}
			cache.session.Busy = frame.Type == "turn.started"
			cache.session.MainTurnActive = cache.session.Busy
			if frame.Type == "turn.started" {
				cache.session.Activity = "turn"
			} else {
				cache.session.Activity = "idle"
				cache.session.PendingInteraction = "none"
				cache.interactions = retainEndedInteractions(cache.interactions)
				cache.liveInteractionsCurrent = false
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
			if frame.NativeInteraction.ID != "" {
				if cache.interactions == nil {
					cache.interactions = make(map[string]NativeInteraction)
				} else {
					cache.interactions = maps.Clone(cache.interactions)
				}
				cache.interactions[frame.NativeInteraction.ID] = frame.NativeInteraction
				cache.interactionRevision++
				cache.liveInteractionsCurrent = true
				pendingKind := "none"
				for _, item := range cache.interactions {
					if item.Status != "ended" {
						if item.Kind == "approval" {
							pendingKind = "approval"
							break
						}
						if item.Kind == "question" {
							pendingKind = "question"
						}
					}
				}
				cache.session.PendingInteraction = pendingKind
			}
		case "task.list", "task":
			applyTaskFrameToCache(&cache, frame)
		case "agent":
			agentState := frame.AsAgentState()
			cache.agent = &agentState
			if agentState.Model != "" {
				cache.session.Model = agentState.Model
			}
			if agentState.Status != "" {
				cache.session.Status = agentState.Status
				if agentState.Status == "running" {
					cache.session.Busy = true
					cache.session.MainTurnActive = true
					cache.session.Activity = "turn"
				} else if agentState.Status == "idle" {
					cache.session.MainTurnActive = false
				}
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
		case "todo":
			cache.todos = slices.Clone(frame.TodoItems)
		case "notice":
			notice := frame.AsNotice()
			notices := append(slices.Clone(cache.notices), notice)
			if len(notices) > 20 {
				notices = notices[len(notices)-20:]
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
					if index < 0 {
						cache.turns[turnIndex].Items = append(items, frame.Item)
					} else {
						cache.turns[turnIndex].Items[index] = frame.Item
					}
				case "item.removed":
					if index >= 0 {
						cache.turns[turnIndex].Items = append(items[:index], items[index+1:]...)
					}
				case "item.updated":
					if index >= 0 {
						raw, _ := json.Marshal(items[index])
						var merged map[string]any
						_ = json.Unmarshal(raw, &merged)
						var changes map[string]any
						_ = json.Unmarshal(frame.Set, &changes)
						for key, value := range changes {
							merged[key] = value
						}
						raw, _ = json.Marshal(merged)
						_ = json.Unmarshal(raw, &cache.turns[turnIndex].Items[index])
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
		case "goal":
			cache.goal = frame.Goal
			cache.goalKnown = true
		}
		s.cache[frame.SessionID] = cache
		s.bus.Publish("session:"+frame.SessionID, sessionViewFromCache(cache))
	}
	s.publishActivity(frame)
	s.mu.Unlock()
	if frame.Type == "compaction.completed" || frame.Type == "compaction.cancelled" || frame.Type == "compaction.blocked" {
		s.finishCompaction(frame)
	}
	s.noteUserMessageFromFrame(frame)
	if ok && frame.Type == "turn.ended" && frame.Turn.Error != nil && frame.Turn.Error.StatusCode == http.StatusTooManyRequests {
		s.publishRateLimitedEvent(frame.SessionID)
	}
}

func applyTaskFrameToCache(cache *cachedSession, frame NativeFrame) {
	agentID := frame.AgentID
	if agentID == "" {
		agentID = "main"
	}
	if cache.tasks == nil {
		cache.tasks = map[string]NativeTask{}
	} else {
		cache.tasks = maps.Clone(cache.tasks)
	}
	switch frame.Type {
	case "task.list":
		for id, existing := range cache.tasks {
			existingAgent := existing.AgentID
			if existingAgent == "" {
				existingAgent = "main"
			}
			if existingAgent == agentID {
				delete(cache.tasks, id)
			}
		}
		for _, task := range frame.Tasks {
			if task.TaskID == "" {
				continue
			}
			if task.SessionID == "" {
				task.SessionID = frame.SessionID
			}
			if task.AgentID == "" {
				task.AgentID = agentID
			}
			cache.tasks[task.TaskID] = task
		}
	case "task":
		task := frame.AsTask()
		if task.TaskID == "" {
			return
		}
		if task.SessionID == "" {
			task.SessionID = frame.SessionID
		}
		if task.AgentID == "" {
			task.AgentID = agentID
		}
		cache.tasks[task.TaskID] = task
	}
}

func (s *NativeService) createSession(ctx context.Context, input map[string]any) (NativeSession, error) {
	cwd := stringInput(input, "cwd")
	if cwd == "" {
		cwd = s.cwd
	}
	body := map[string]any{"metadata": map[string]any{"cwd": cwd}}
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
	if err == nil && !isKeepAlivePrompt(text) {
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
	// The new session's working directory, model and title are chosen by the
	// caller. They only apply when this handoff creates the session: handing off
	// into an existing conversation must not silently move it to another
	// directory or switch its model out from under the user. `model` is validated
	// here and applied through the prompt below, which is where the official
	// client reads it.
	cwd, _, title, err := s.handoffNewSession(ctx, input)
	if err != nil {
		return nil, err
	}
	created := false
	if id == "" {
		session, createErr := s.createSession(ctx, map[string]any{"title": title, "cwd": cwd})
		if createErr != nil {
			return nil, createErr
		}
		id = session.ID
		created = true
	}
	input["id"] = id
	// A model in the prompt body is only meaningful for a session this call just
	// created; an existing target keeps whatever model it already uses. It is
	// applied on the first turn because that is where the official client reads
	// it, and it is dropped for an existing session for the same reason.
	if !created {
		delete(input, "model")
	}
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
	if model != "" {
		catalog, catalogErr := s.kap.Models(ctx)
		if catalogErr != nil {
			return "", "", "", errors.New("无法核对模型列表，请稍后重试")
		}
		known := false
		for _, item := range catalog {
			if item.ID == model {
				known = true
				break
			}
		}
		if !known {
			return "", "", "", errors.New("交接模型不在可用模型列表中")
		}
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

func runGitCapped(ctx context.Context, cwd string, limit int, args ...string) (string, bool, error) {
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", cwd}, args...)...)
	out := &limitedBuffer{limit: limit}
	var errBuf bytes.Buffer
	cmd.Stdout = out
	cmd.Stderr = &errBuf
	err := cmd.Run()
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
	inside, _, insideErr := runGitCapped(gitCtx, cwd, 256, "rev-parse", "--is-inside-work-tree")
	if insideErr != nil || strings.TrimSpace(inside) != "true" {
		return unavailable("该会话工作目录不是 Git 仓库，无法读取工作区 Diff。"), nil
	}
	statusRaw, statusCap, statusErr := runGitCapped(gitCtx, cwd, 16<<10, "status", "--short", "--untracked-files=normal")
	if statusErr != nil {
		return unavailable("无法读取 Git 工作区状态，请确认 Git 仓库可访问。"), nil
	}
	var diffRaw string
	var diffCap bool
	if _, _, headErr := runGitCapped(gitCtx, cwd, 256, "rev-parse", "--verify", "HEAD"); headErr == nil {
		var diffErr error
		diffRaw, diffCap, diffErr = runGitCapped(gitCtx, cwd, 64<<10, "diff", "--no-color", "--no-ext-diff", "HEAD")
		if diffErr != nil {
			return unavailable("读取 Git Diff 失败，请确认工作区可访问。"), nil
		}
	} else {
		staged, stagedCap, _ := runGitCapped(gitCtx, cwd, 32<<10, "diff", "--no-color", "--no-ext-diff", "--cached")
		unstaged, unstagedCap, _ := runGitCapped(gitCtx, cwd, 32<<10, "diff", "--no-color", "--no-ext-diff")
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

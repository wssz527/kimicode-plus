package desktop

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"time"
)

type IdleKeepAliveSettings struct {
	Enabled         bool `json:"enabled"`
	DefaultCount    int  `json:"defaultCount"`
	MinQuotaPercent int  `json:"minQuotaPercent"`
}

// KeepAliveSettings preserves the serialized shape used by older automation clients.
type KeepAliveSettings struct {
	Enabled bool `json:"enabled"`
	Minutes int  `json:"minutes"`
}

// CompactionSettings configures idle auto-compaction. When idle keepalive is active
// for a session, compaction waits until keepalive finishes before taking over.
type CompactionSettings struct {
	Enabled          bool `json:"enabled"`
	IdleMinutes      int  `json:"idleMinutes"`
	ContextThreshold int  `json:"contextThreshold"`
}

type RecoveryEntry struct {
	ID              string `json:"id"`
	Kind            string `json:"kind"`
	Title           string `json:"title"`
	Status          string `json:"status"`
	NextAt          string `json:"nextAt,omitempty"`
	Note            string `json:"note,omitempty"`
	TurnID          string `json:"turnId,omitempty"`
	ContextRevision string `json:"contextRevision,omitempty"`
	DetectedAt      string `json:"detectedAt,omitempty"`
}

type RateLimitedSession struct {
	SessionID       string `json:"sessionId"`
	Title           string `json:"title,omitempty"`
	TurnID          string `json:"turnId,omitempty"`
	ContextRevision string `json:"contextRevision,omitempty"`
	DetectedAt      string `json:"detectedAt,omitempty"`
	Status          string `json:"status"`
	Note            string `json:"note,omitempty"`
}

type RecoverySettings struct {
	Enabled             bool                 `json:"enabled"`
	IntervalSeconds     int                  `json:"intervalSeconds"`
	Entries             []RecoveryEntry      `json:"entries"`
	RateLimitedSessions []RateLimitedSession `json:"rateLimitedSessions,omitempty"`
}

type AutomationSettings struct {
	KeepAlive     KeepAliveSettings     `json:"keepAlive"`
	IdleKeepAlive IdleKeepAliveSettings `json:"idleKeepAlive"`
	Compaction    CompactionSettings    `json:"compaction"`
	Recovery      RecoverySettings      `json:"recovery"`
}

func defaultIdleKeepAliveSettings() IdleKeepAliveSettings {
	return IdleKeepAliveSettings{
		Enabled:         false,
		DefaultCount:    2,
		MinQuotaPercent: 10,
	}
}

func defaultAutomationSettings() AutomationSettings {
	return AutomationSettings{
		KeepAlive:     KeepAliveSettings{Enabled: false, Minutes: 25},
		IdleKeepAlive: defaultIdleKeepAliveSettings(),
		Compaction:    CompactionSettings{Enabled: false, IdleMinutes: 25, ContextThreshold: 60},
		Recovery:      RecoverySettings{Enabled: false, IntervalSeconds: 60, Entries: []RecoveryEntry{}},
	}
}

func (s *NativeService) automationSettings(ctx context.Context) (AutomationSettings, error) {
	settings := defaultAutomationSettings()
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT data FROM native_state WHERE key='automation'`).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return settings, nil
	}
	if err != nil {
		return settings, err
	}
	if err = json.Unmarshal([]byte(raw), &settings); err != nil {
		return settings, errors.New("自动化设置无法读取，请重新保存")
	}
	if settings.Recovery.Entries == nil {
		settings.Recovery.Entries = []RecoveryEntry{}
	}
	settings.KeepAlive.Enabled = false
	return settings, validateAutomationSettings(settings)
}

const (
	idleKeepAliveMinCount = 1
	idleKeepAliveMaxCount = 20
)

func validateAutomationSettings(settings AutomationSettings) error {
	if settings.IdleKeepAlive.DefaultCount < idleKeepAliveMinCount || settings.IdleKeepAlive.DefaultCount > idleKeepAliveMaxCount {
		return errors.New("默认保活次数须为 1–20 次")
	}
	if settings.IdleKeepAlive.MinQuotaPercent < 0 || settings.IdleKeepAlive.MinQuotaPercent > 100 {
		return errors.New("额度停止阈值须为 0–100%")
	}
	if settings.Compaction.IdleMinutes < 5 || settings.Compaction.IdleMinutes > 1440 {
		return errors.New("空闲阈值须为 5–1440 分钟")
	}
	if settings.Compaction.ContextThreshold < 1 || settings.Compaction.ContextThreshold > 100 {
		return errors.New("上下文阈值须为 1–100%")
	}
	if settings.Recovery.IntervalSeconds < 15 || settings.Recovery.IntervalSeconds > 3600 {
		return errors.New("额度检测间隔须为 15–3600 秒")
	}
	return nil
}

func (s *NativeService) storeAutomationSettings(ctx context.Context, settings AutomationSettings) error {
	if err := validateAutomationSettings(settings); err != nil {
		return err
	}
	if settings.Recovery.Entries == nil {
		settings.Recovery.Entries = []RecoveryEntry{}
	}
	settings.Recovery.RateLimitedSessions = nil
	settings.KeepAlive.Enabled = false
	data, err := json.Marshal(settings)
	if err != nil {
		return err
	}
	_, err = s.db.ExecContext(ctx, `INSERT INTO native_state(key,data) VALUES('automation',?) ON CONFLICT(key) DO UPDATE SET data=excluded.data`, string(data))
	return err
}

func (s *NativeService) publishAutomationSettings(settings AutomationSettings) {
	settings.Recovery = s.enrichRecoverySettings(settings.Recovery)
	s.bus.Publish("automation", settings)
	s.bus.Publish("recovery", settings.Recovery)
}

func (s *NativeService) saveAutomationSettings(ctx context.Context, payload json.RawMessage) (AutomationSettings, error) {
	s.automationMu.Lock()
	defer s.automationMu.Unlock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		settings = defaultAutomationSettings()
	}
	var rawMap map[string]json.RawMessage
	if err := json.Unmarshal(payload, &rawMap); err != nil || rawMap == nil {
		return settings, errors.New("自动化设置格式无效")
	}
	if raw, ok := rawMap["keepAlive"]; ok {
		if err := json.Unmarshal(raw, &settings.KeepAlive); err != nil {
			return settings, errors.New("自动化设置 keepAlive 格式无效")
		}
	}
	if raw, ok := rawMap["idleKeepAlive"]; ok {
		if err := json.Unmarshal(raw, &settings.IdleKeepAlive); err != nil {
			return settings, errors.New("自动化设置 idleKeepAlive 格式无效")
		}
	}
	if raw, ok := rawMap["compaction"]; ok {
		if err := json.Unmarshal(raw, &settings.Compaction); err != nil {
			return settings, errors.New("自动化设置 compaction 格式无效")
		}
	}
	if raw, ok := rawMap["recovery"]; ok {
		// Clients may only adjust recovery policy knobs here; recovery.entries is
		// exclusively maintained by watch/unwatch and the recovery ticker so a
		// stale snapshot from another tab can never resurrect or drop watched items.
		var patch struct {
			Enabled         *bool `json:"enabled"`
			IntervalSeconds *int  `json:"intervalSeconds"`
		}
		if err := json.Unmarshal(raw, &patch); err != nil {
			return settings, errors.New("自动化设置 recovery 格式无效")
		}
		if patch.Enabled != nil {
			settings.Recovery.Enabled = *patch.Enabled
		}
		if patch.IntervalSeconds != nil {
			settings.Recovery.IntervalSeconds = *patch.IntervalSeconds
		}
		for index := range settings.Recovery.Entries {
			if settings.Recovery.Enabled {
				if settings.Recovery.Entries[index].NextAt == "" {
					settings.Recovery.Entries[index].NextAt = time.Now().UTC().Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
				}
			} else {
				settings.Recovery.Entries[index].NextAt = ""
			}
		}
	}
	settings.KeepAlive.Enabled = false
	if err := s.storeAutomationSettings(ctx, settings); err != nil {
		return settings, err
	}
	s.wakeAutomation()
	s.publishAutomationSettings(settings)
	return settings, nil
}

func (s *NativeService) setRecovery(ctx context.Context, payload json.RawMessage) (RecoverySettings, error) {
	s.automationMu.Lock()
	defer s.automationMu.Unlock()
	settings, err := s.automationSettings(ctx)
	if err != nil {
		return settings.Recovery, err
	}
	var input struct {
		Enabled         *bool `json:"enabled"`
		IntervalSeconds *int  `json:"intervalSeconds"`
	}
	if err = json.Unmarshal(payload, &input); err != nil {
		return settings.Recovery, errors.New("额度恢复设置格式无效")
	}
	if input.Enabled != nil {
		settings.Recovery.Enabled = *input.Enabled
	}
	if input.IntervalSeconds != nil {
		settings.Recovery.IntervalSeconds = *input.IntervalSeconds
	}
	for index := range settings.Recovery.Entries {
		if settings.Recovery.Enabled {
			if settings.Recovery.Entries[index].NextAt == "" {
				settings.Recovery.Entries[index].NextAt = time.Now().UTC().Add(time.Duration(settings.Recovery.IntervalSeconds) * time.Second).Format(time.RFC3339)
			}
		} else {
			settings.Recovery.Entries[index].NextAt = ""
		}
	}
	if err = s.storeAutomationSettings(ctx, settings); err != nil {
		return settings.Recovery, err
	}
	s.wakeAutomation()
	s.publishAutomationSettings(settings)
	return settings.Recovery, nil
}

type automationIntent struct {
	ID              string
	Kind            string
	HostID          string
	SessionID       string
	ModelID         string
	ContextRevision string
	State           string
	CreatedAt       time.Time
	UpdatedAt       time.Time
	Result          string
}

package desktop

import (
	"time"

	"enhancedkimi/internal/cache"
)

const (
	idleKeepAlivePrompt = "[保活]仅回复1"
	keepAliveSent       = "sent"
	keepAliveHit        = "hit"
	keepAliveMiss       = "miss"
	keepAliveUnknown    = "unknown"
)

func (s *NativeService) keepAliveWindow() time.Duration {
	if s.verifyWindow > 0 {
		return s.verifyWindow
	}
	return 5 * time.Minute
}

func judgeKeepAlive(step cache.Step, reportsCache bool) (state, note string) {
	if step.InputCacheRead > 0 {
		return keepAliveHit, "保活请求读取了缓存"
	}
	if step.InputCacheCreation > 0 || (reportsCache && step.InputOther > 0) {
		return keepAliveMiss, "保活请求未读取缓存"
	}
	return keepAliveUnknown, "保活请求未提供可核实的缓存用量"
}

func applyRetentionPolicy(policy ResolvedCachePolicy, _ []cache.RetentionBucket) ResolvedCachePolicy {
	policy.Source = "fallback"
	policy.WindowMinutes = 5
	policy.IntervalMinutes = 4
	if policy.ProviderType == ProviderTypeSubscription {
		policy.WindowMinutes = cache.DefaultSubscriptionWindowMinutes
		policy.IntervalMinutes = cache.DefaultSubscriptionIntervalMinutes
	}
	return policy
}

// keepAliveTokenEstimate is the pre-send lower bound for one probe, not a ceiling.
// It covers the context the probe re-reads (the last main step's input, or the
// session's reported context when larger) plus a fixed reserve for the probe text
// and its short reply.
func keepAliveTokenEstimate(session NativeSession, step cache.Step) int64 {
	input := step.InputOther + step.InputCacheRead + step.InputCacheCreation
	if session.Usage != nil {
		input = max(input, session.Usage.ContextTokens)
	}
	if input <= 0 {
		return 0
	}
	return input + 256
}

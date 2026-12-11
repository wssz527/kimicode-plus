package quota_test

import (
	"context"
	"testing"

	"enhancedkimi/internal/quota"
)

// Regression test for Bug 1: CodeUsage.Refresh snapshots c.epoch AFTER
// CredentialResolver returns instead of before, allowing Invalidate("account_switched")
// during CredentialResolver I/O to leak Account A's quota as Status "ok".
func TestCodeUsageInvalidateDuringCredentialResolver(t *testing.T) {
	inResolver := make(chan struct{})
	releaseResolver := make(chan struct{})

	recorder := &recorder{reply: func(call) (int, string) {
		return 200, codeUsageReply
	}}

	reader := quota.NewCodeUsage(quota.CodeUsageOptions{
		CredentialResolver: func(ctx context.Context) (quota.CodeCredentialResolution, bool) {
			close(inResolver)
			<-releaseResolver
			return quota.CodeCredentialResolution{
				Source:      quota.CodeSourceLocal,
				Secret:      "token-account-a",
				IdentityKey: "kimi-code-a:uid-a::cv_1",
			}, true
		},
		HTTPClient: recorder.client(),
	})

	done := make(chan quota.CodeUsageState, 1)
	go func() {
		done <- reader.Refresh(context.Background())
	}()

	<-inResolver
	reader.Invalidate("account_switched")
	close(releaseResolver)
	<-done

	st := reader.State()
	if st.Status == "ok" || len(st.Windows) != 0 || st.Wallet != nil {
		t.Fatalf("stale Refresh resolved before Invalidate leaked Account A quota as %q: %+v", st.Status, st)
	}
}

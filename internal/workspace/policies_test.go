package workspace

import (
	"testing"
	"time"
)

func TestCompactionRequiresNativeAndTowerEvidence(t *testing.T) {
	now := time.Now()
	s := SessionState{LastActivity: now.Add(-26 * time.Minute), Revision: "v1", WorkerRunning: true}
	p := CompactionPolicy{}
	if p.Eligible(now, s) {
		t.Fatal("default must be off")
	}
	p.Enabled = true
	p.NativeVerified = true
	if p.Eligible(now, s) {
		t.Fatal("worker must not pass without native verification")
	}
	p.TowerWorkerVerified = true
	if !p.Eligible(now, s) {
		t.Fatal("verified idle controller should be eligible")
	}
	s.ToolBusy = true
	if p.Eligible(now, s) {
		t.Fatal("tool activity must block")
	}
}

func TestCompactionUnknownActivityNeverBecomesIdle(t *testing.T) {
	p := CompactionPolicy{Enabled: true, NativeVerified: true}
	s := SessionState{Revision: "synthetic-revision"}
	if p.Eligible(time.Now(), s) {
		t.Fatal("unknown activity timestamp must block native scheduling")
	}
}

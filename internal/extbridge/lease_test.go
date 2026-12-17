package extbridge

import (
	"context"
	"path/filepath"
	"testing"
)

func TestClassifyPACURLFourWay(t *testing.T) {
	lease := &SharedLease{
		SchemaVersion: LeaseSchemaVersion,
		Owner: &LeaseOwner{
			AppID:   SiblingKimiWorkAppID,
			AppName: SiblingKimiWorkAppName,
			Port:    28766,
			PACURL:  "http://127.0.0.1:28766/kwp-extbridge.pac",
		},
	}

	if got := ClassifyPACURL("", 28767, lease); got.Kind != PACOwnerNone {
		t.Fatalf("empty URL kind = %q, want none", got.Kind)
	}

	self := ClassifyPACURL("http://127.0.0.1:28767/kcp-extbridge.pac", 28767, lease)
	if self.Kind != PACOwnerSelf || !self.MatchesOwnPort || self.Port != 28767 {
		t.Fatalf("self classification = %+v", self)
	}

	selfWrongPort := ClassifyPACURL("http://127.0.0.1:29999/kcp-extbridge.pac", 28767, lease)
	if selfWrongPort.Kind != PACOwnerSelf || selfWrongPort.MatchesOwnPort {
		t.Fatalf("self wrong port classification = %+v", selfWrongPort)
	}

	sibKWP := ClassifyPACURL("http://127.0.0.1:28766/kwp-extbridge.pac", 28767, lease)
	if sibKWP.Kind != PACOwnerSibling || sibKWP.Sibling == nil || sibKWP.Sibling.AppID != SiblingKimiWorkAppID {
		t.Fatalf("sibling kwp classification = %+v", sibKWP)
	}

	sibLegacy := ClassifyPACURL("http://127.0.0.1:28766/extbridge.pac", 28767, lease)
	if sibLegacy.Kind != PACOwnerSibling || sibLegacy.Sibling == nil || sibLegacy.Sibling.AppID != SiblingKimiWorkAppID {
		t.Fatalf("sibling legacy classification = %+v", sibLegacy)
	}

	thirdParty := ClassifyPACURL("http://127.0.0.1:7890/clash.pac", 28767, lease)
	if thirdParty.Kind != PACOwnerThirdParty {
		t.Fatalf("third-party classification = %+v", thirdParty)
	}

	remoteThirdParty := ClassifyPACURL("https://corp.example.com/proxy.pac", 28767, lease)
	if remoteThirdParty.Kind != PACOwnerThirdParty {
		t.Fatalf("remote third-party classification = %+v", remoteThirdParty)
	}
}

func TestPeacefulHandoverPreservesOriginalProxyAndSiblingSafety(t *testing.T) {
	dir := t.TempDir()
	leasePath := filepath.Join(dir, "extbridge-lease.json")

	// Simulate KimiWork + already holding the lease and having captured the user's true originalProxy.
	initialLease := SharedLease{
		SchemaVersion: LeaseSchemaVersion,
		Owner: &LeaseOwner{
			AppID:       SiblingKimiWorkAppID,
			AppName:     SiblingKimiWorkAppName,
			Port:        28766,
			PACURL:      "http://127.0.0.1:28766/kwp-extbridge.pac",
			ModelPrefix: "kwp/",
		},
		OriginalProxy: &SharedOriginalProxy{
			CapturedBy:     SiblingKimiWorkAppID,
			CapturedAt:     1700000000000,
			WinHadURL:      true,
			WinPreviousURL: "https://corp.example.com/orig.pac",
		},
		Peers: []LeasePeer{},
	}
	if err := WriteSharedLease(leasePath, initialLease); err != nil {
		t.Fatalf("WriteSharedLease: %v", err)
	}

	livePAC := "http://127.0.0.1:28766/kwp-extbridge.pac"
	applyCalls := 0
	restoreCalls := 0
	silent := true

	mgr := NewManager(Options{
		StateDir:        dir,
		SharedLeasePath: leasePath,
		SilentSysProxy:  &silent,
		VerifyTrust: func(context.Context, string, []byte, string) (bool, error) {
			return true, nil
		},
		InspectSysProxy: func(_ context.Context, _ int) SystemProxyStatus {
			return SystemProxyStatus{
				Supported:     true,
				ConfiguredURL: livePAC,
			}
		},
		ApplySysProxy: func(_ context.Context, _ string, pacURL string) error {
			applyCalls++
			livePAC = pacURL
			return nil
		},
		RestoreSysProxy: func(_ context.Context, _ string, _ int) error {
			restoreCalls++
			livePAC = ""
			return nil
		},
		ProbeSiblingAlive: func(context.Context, string, int) bool {
			return true
		},
	})
	defer mgr.Close()

	cfg := DefaultConfig()
	cfg.Enabled = true
	cfg.Port = 0 // overridden by Configure -> DefaultPort, use explicit free port below
	cfg.Port = pickFreePort(t)
	if err := mgr.Configure(cfg); err != nil {
		t.Fatalf("Configure: %v", err)
	}

	// 1. Background SyncSilentSystemProxy MUST yield to KimiWork +.
	mgr.SyncSilentSystemProxy(context.Background())
	if applyCalls != 0 {
		t.Fatalf("SyncSilentSystemProxy stole PAC from sibling (applyCalls=%d)", applyCalls)
	}
	st := mgr.Status(context.Background())
	if st.SystemProxy.SiblingOwner == nil || st.SystemProxy.SiblingOwner.AppID != SiblingKimiWorkAppID || !st.SystemProxy.SiblingOwner.Alive {
		t.Fatalf("expected active KimiWork + sibling status, got %+v", st.SystemProxy)
	}

	// 2. Restore / UninstallCA / Close while sibling owns PAC must NOT touch sibling's PAC or lease.
	if _, err := mgr.RestoreSystemProxy(context.Background()); err != nil {
		t.Fatalf("RestoreSystemProxy: %v", err)
	}
	if restoreCalls != 0 || livePAC != "http://127.0.0.1:28766/kwp-extbridge.pac" {
		t.Fatalf("RestoreSystemProxy disturbed sibling PAC: calls=%d live=%q", restoreCalls, livePAC)
	}

	// 3. Explicit user OneClickTakeover performs peaceful handover and preserves originalProxy.
	res, err := mgr.OneClickTakeover(context.Background(), cfg)
	if err != nil || !res.OK {
		t.Fatalf("OneClickTakeover failed: res=%+v err=%v", res, err)
	}
	if applyCalls != 1 || !IsOurPACURL(livePAC, cfg.Port) {
		t.Fatalf("expected takeover to switch PAC to self: applyCalls=%d live=%q", applyCalls, livePAC)
	}
	afterHandover, ok := ReadSharedLease(leasePath)
	if !ok || afterHandover.Owner == nil || afterHandover.Owner.AppID != AppID || afterHandover.Owner.ModelPrefix != ModelPrefix {
		t.Fatalf("unexpected lease owner after handover: %+v", afterHandover)
	}
	if afterHandover.OriginalProxy == nil || afterHandover.OriginalProxy.WinPreviousURL != "https://corp.example.com/orig.pac" {
		t.Fatalf("originalProxy was lost during peaceful handover: %+v", afterHandover.OriginalProxy)
	}

	// 4. Explicit disable when self owns PAC restores and clears lease cleanly.
	cfg.Enabled = false
	if _, err := mgr.OneClickTakeover(context.Background(), cfg); err != nil {
		t.Fatalf("disable OneClickTakeover: %v", err)
	}
	if restoreCalls != 1 || livePAC != "" {
		t.Fatalf("expected disable to restore self PAC: restoreCalls=%d live=%q", restoreCalls, livePAC)
	}
	if _, exists := ReadSharedLease(leasePath); exists {
		t.Fatalf("expected shared lease file to be removed after clean self restore")
	}
}

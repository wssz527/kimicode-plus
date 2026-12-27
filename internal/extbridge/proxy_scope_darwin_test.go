//go:build darwin

package extbridge

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestDarwinCrossInstanceRestoreWithoutLocalEvidencePreservesActiveOwner(t *testing.T) {
	profile := KimiCodeProfile()
	pacA := "http://127.0.0.1:28767" + profile.CanonicalPACPath
	services := []string{"Wi-Fi"}
	thirdParty := map[string]darwinServiceSetting{
		"Wi-Fi": {url: "https://office.example/office.pac", enabled: false},
	}

	for _, tc := range []struct {
		name  string
		portB int
	}{
		{name: "different port", portB: 28768},
		{name: "same port", portB: 28767},
	} {
		t.Run(tc.name, func(t *testing.T) {
			world := newFakeDarwinProxy(services, cloneDarwinState(thirdParty))
			root := t.TempDir()
			stateA := filepath.Join(root, "instance-a")
			stateB := filepath.Join(root, "instance-b")
			leasePath := filepath.Join(root, "extbridge-lease.json")

			if err := applySystemProxyAt(context.Background(), profile, stateA, pacA, leasePath, world.runtime()); err != nil {
				t.Fatalf("instance A apply: %v", err)
			}
			applyTx := world.transactionCalls
			leaseBefore, ok := ReadSharedLease(leasePath)
			if !ok || leaseBefore.Owner == nil {
				t.Fatalf("expected active lease after instance A apply: %+v (exists=%v)", leaseBefore, ok)
			}
			backupBefore := readSysProxyBackup(stateA)
			if !backupBefore.TakenOver || backupBefore.Ownership == nil || backupBefore.Ownership.Port != 28767 || backupBefore.Ownership.PACURL != pacA {
				t.Fatalf("unexpected takeover evidence for A: %+v", backupBefore)
			}

			if tc.portB != 28767 {
				stB := inspectSystemProxyWithRuntime(context.Background(), profile, tc.portB, leasePath, world.runtime())
				if stB.Active || stB.OwnService {
					t.Fatalf("instance B on port %d should not claim A's service: %+v", tc.portB, stB)
				}
			}

			// Unmanaged instance B has no local backup/evidence and must not touch A's PAC, backup, or lease.
			if err := restoreSystemProxyAtPort(context.Background(), profile, stateB, tc.portB, leasePath, world.runtime()); err != nil {
				t.Fatalf("instance B restore by port: %v", err)
			}
			if err := restoreSystemProxyAt(context.Background(), profile, stateB, leasePath, world.runtime()); err != nil {
				t.Fatalf("instance B restore via helper: %v", err)
			}

			if world.transactionCalls != applyTx {
				t.Fatalf("instance B triggered transactions: got %d, want %d", world.transactionCalls, applyTx)
			}
			assertDarwinState(t, world, map[string]darwinServiceSetting{
				"Wi-Fi": {url: pacA, enabled: true},
			})
			leaseAfter, ok := ReadSharedLease(leasePath)
			if !ok || !reflect.DeepEqual(leaseAfter, leaseBefore) {
				t.Fatalf("instance B modified shared lease: got %+v, want %+v", leaseAfter, leaseBefore)
			}
			if !reflect.DeepEqual(readSysProxyBackup(stateA), backupBefore) {
				t.Fatalf("instance B modified instance A backup")
			}
			if _, err := os.Stat(sysProxyBackupPath(stateB)); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("instance B should not create backup: %v", err)
			}

			// Instance A can still restore its own PAC back to original third-party settings.
			if err := restoreSystemProxyAtPort(context.Background(), profile, stateA, 28767, leasePath, world.runtime()); err != nil {
				t.Fatalf("instance A restore: %v", err)
			}
			assertDarwinState(t, world, thirdParty)
			if _, err := os.Stat(sysProxyBackupPath(stateA)); !errors.Is(err, os.ErrNotExist) {
				t.Fatalf("instance A backup should be removed after restore: %v", err)
			}
			if _, ok := ReadSharedLease(leasePath); ok {
				t.Fatalf("shared lease should be removed after owner restore")
			}
		})
	}
}

func TestDarwinCrossInstanceSamePortDifferentStateDirAndSupersededOwner(t *testing.T) {
	profile := KimiCodeProfile()
	pacURL := "http://127.0.0.1:28767" + profile.CanonicalPACPath
	services := []string{"Wi-Fi"}
	thirdParty := map[string]darwinServiceSetting{
		"Wi-Fi": {url: "https://office.example/office.pac", enabled: false},
	}

	world := newFakeDarwinProxy(services, cloneDarwinState(thirdParty))
	root := t.TempDir()
	stateA := filepath.Join(root, "dir-a")
	stateB := filepath.Join(root, "dir-b")
	stateC := filepath.Join(root, "dir-c")
	leasePath := filepath.Join(root, "extbridge-lease.json")

	// Instance A takes over first, then instance B on the exact same port takes over.
	if err := applySystemProxyAt(context.Background(), profile, stateA, pacURL, leasePath, world.runtime()); err != nil {
		t.Fatalf("instance A apply: %v", err)
	}
	backupA := readSysProxyBackup(stateA)
	if err := applySystemProxyAt(context.Background(), profile, stateB, pacURL, leasePath, world.runtime()); err != nil {
		t.Fatalf("instance B apply: %v", err)
	}
	txAfterB := world.transactionCalls
	leaseB, ok := ReadSharedLease(leasePath)
	if !ok || leaseB.Owner == nil {
		t.Fatalf("expected active lease for instance B")
	}
	backupB := readSysProxyBackup(stateB)
	if backupB.Ownership == nil || backupA.Ownership == nil || backupB.Ownership.LeaseUpdatedAt <= backupA.Ownership.LeaseUpdatedAt {
		t.Fatalf("expected monotonic lease timestamp: A=%+v B=%+v", backupA.Ownership, backupB.Ownership)
	}

	// Superseded instance A (same port, different stateDir) must not touch B's PAC, backup, or lease.
	if err := restoreSystemProxyAtPort(context.Background(), profile, stateA, 28767, leasePath, world.runtime()); err != nil {
		t.Fatalf("superseded A restore: %v", err)
	}
	if world.transactionCalls != txAfterB {
		t.Fatalf("superseded A executed transaction: got %d, want %d", world.transactionCalls, txAfterB)
	}
	assertDarwinState(t, world, map[string]darwinServiceSetting{
		"Wi-Fi": {url: pacURL, enabled: true},
	})
	if gotLease, _ := ReadSharedLease(leasePath); !reflect.DeepEqual(gotLease, leaseB) {
		t.Fatalf("superseded A modified lease: got %+v, want %+v", gotLease, leaseB)
	}
	if !reflect.DeepEqual(readSysProxyBackup(stateA), backupA) {
		t.Fatalf("superseded A should not modify or delete its backup when blocked")
	}

	// Copying B's backup file into another stateDir C must also be rejected.
	rawB, err := os.ReadFile(sysProxyBackupPath(stateB))
	if err != nil {
		t.Fatalf("read backup B: %v", err)
	}
	copiedPath := sysProxyBackupPath(stateC)
	if err := os.MkdirAll(filepath.Dir(copiedPath), 0o700); err != nil {
		t.Fatalf("mkdir stateC: %v", err)
	}
	if err := os.WriteFile(copiedPath, rawB, 0o600); err != nil {
		t.Fatalf("write copied backup: %v", err)
	}
	if err := restoreSystemProxyAtPort(context.Background(), profile, stateC, 28767, leasePath, world.runtime()); err != nil {
		t.Fatalf("copied backup restore: %v", err)
	}
	if world.transactionCalls != txAfterB {
		t.Fatalf("copied stateDir executed transaction: got %d, want %d", world.transactionCalls, txAfterB)
	}
	if _, err := os.Stat(copiedPath); err != nil {
		t.Fatalf("copied backup should remain untouched when blocked: %v", err)
	}

	// Current owner B restores cleanly and recovers original third-party PAC.
	if err := restoreSystemProxyAtPort(context.Background(), profile, stateB, 28767, leasePath, world.runtime()); err != nil {
		t.Fatalf("instance B restore: %v", err)
	}
	assertDarwinState(t, world, thirdParty)
	if _, ok := ReadSharedLease(leasePath); ok {
		t.Fatalf("lease should be cleared after B restore")
	}
}

func TestDarwinCrossInstanceDifferentPortAndForeignLeaseDoNotTouchState(t *testing.T) {
	selfProfile := KimiCodeProfile()
	siblingProfile := KimiWorkProfile()
	pacA := "http://127.0.0.1:28767" + selfProfile.CanonicalPACPath
	pacB := "http://127.0.0.1:28768" + selfProfile.CanonicalPACPath
	pacSibling := "http://127.0.0.1:28766" + siblingProfile.CanonicalPACPath
	thirdParty := map[string]darwinServiceSetting{
		"Wi-Fi": {url: "https://office.example/office.pac", enabled: false},
	}

	t.Run("different port owner protects active PAC", func(t *testing.T) {
		world := newFakeDarwinProxy([]string{"Wi-Fi"}, cloneDarwinState(thirdParty))
		root := t.TempDir()
		stateA := filepath.Join(root, "a")
		stateB := filepath.Join(root, "b")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		if err := applySystemProxyAt(context.Background(), selfProfile, stateA, pacA, leasePath, world.runtime()); err != nil {
			t.Fatalf("apply A: %v", err)
		}
		backupA := readSysProxyBackup(stateA)
		if err := applySystemProxyAt(context.Background(), selfProfile, stateB, pacB, leasePath, world.runtime()); err != nil {
			t.Fatalf("apply B: %v", err)
		}
		txAfterB := world.transactionCalls
		leaseB, _ := ReadSharedLease(leasePath)

		if err := restoreSystemProxyAtPort(context.Background(), selfProfile, stateA, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("restore A: %v", err)
		}
		if world.transactionCalls != txAfterB {
			t.Fatalf("restore A ran transaction: got %d, want %d", world.transactionCalls, txAfterB)
		}
		assertDarwinState(t, world, map[string]darwinServiceSetting{
			"Wi-Fi": {url: pacB, enabled: true},
		})
		if gotLease, _ := ReadSharedLease(leasePath); !reflect.DeepEqual(gotLease, leaseB) {
			t.Fatalf("restore A changed B lease: got %+v, want %+v", gotLease, leaseB)
		}
		if !reflect.DeepEqual(readSysProxyBackup(stateA), backupA) {
			t.Fatalf("restore A changed backup A")
		}
	})

	t.Run("mismatched caller port on own stateDir is no-op", func(t *testing.T) {
		world := newFakeDarwinProxy([]string{"Wi-Fi"}, cloneDarwinState(thirdParty))
		root := t.TempDir()
		stateA := filepath.Join(root, "a")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		if err := applySystemProxyAt(context.Background(), selfProfile, stateA, pacA, leasePath, world.runtime()); err != nil {
			t.Fatalf("apply A: %v", err)
		}
		txAfterA := world.transactionCalls
		leaseA, _ := ReadSharedLease(leasePath)
		backupA := readSysProxyBackup(stateA)

		if err := restoreSystemProxyAtPort(context.Background(), selfProfile, stateA, 28768, leasePath, world.runtime()); err != nil {
			t.Fatalf("restore with mismatched port: %v", err)
		}
		if world.transactionCalls != txAfterA {
			t.Fatalf("mismatched port ran transaction")
		}
		assertDarwinState(t, world, map[string]darwinServiceSetting{
			"Wi-Fi": {url: pacA, enabled: true},
		})
		if gotLease, _ := ReadSharedLease(leasePath); !reflect.DeepEqual(gotLease, leaseA) {
			t.Fatalf("mismatched port changed lease")
		}
		if !reflect.DeepEqual(readSysProxyBackup(stateA), backupA) {
			t.Fatalf("mismatched port changed backup")
		}
	})

	t.Run("foreign sibling lease blocks restore", func(t *testing.T) {
		world := newFakeDarwinProxy([]string{"Wi-Fi"}, cloneDarwinState(thirdParty))
		root := t.TempDir()
		stateA := filepath.Join(root, "a")
		stateSibling := filepath.Join(root, "sibling")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		if err := applySystemProxyAt(context.Background(), selfProfile, stateA, pacA, leasePath, world.runtime()); err != nil {
			t.Fatalf("apply A: %v", err)
		}
		backupA := readSysProxyBackup(stateA)
		handoverCtx := context.WithValue(context.Background(), handoverKey{}, true)
		if err := applySystemProxyAt(handoverCtx, siblingProfile, stateSibling, pacSibling, leasePath, world.runtime()); err != nil {
			t.Fatalf("sibling handover apply: %v", err)
		}
		txAfterSibling := world.transactionCalls
		leaseSibling, _ := ReadSharedLease(leasePath)

		if err := restoreSystemProxyAtPort(context.Background(), selfProfile, stateA, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("restore A under sibling lease: %v", err)
		}
		if world.transactionCalls != txAfterSibling {
			t.Fatalf("restore A under sibling lease ran transaction")
		}
		assertDarwinState(t, world, map[string]darwinServiceSetting{
			"Wi-Fi": {url: pacSibling, enabled: true},
		})
		if gotLease, _ := ReadSharedLease(leasePath); !reflect.DeepEqual(gotLease, leaseSibling) {
			t.Fatalf("restore A modified sibling lease")
		}
		if !reflect.DeepEqual(readSysProxyBackup(stateA), backupA) {
			t.Fatalf("restore A modified local backup under sibling lease")
		}
	})

	t.Run("mixed ports restore only own service and preserve original proxy", func(t *testing.T) {
		services := []string{"Wi-Fi", "Ethernet"}
		initial := map[string]darwinServiceSetting{
			"Wi-Fi":    {url: "https://office.example/wifi.pac", enabled: false},
			"Ethernet": {url: "https://office.example/eth.pac", enabled: false},
		}
		world := newFakeDarwinProxy(services, cloneDarwinState(initial))
		root := t.TempDir()
		stateA := filepath.Join(root, "a")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		if err := applySystemProxyAt(context.Background(), selfProfile, stateA, pacA, leasePath, world.runtime()); err != nil {
			t.Fatalf("apply A: %v", err)
		}
		// Simulate another same-product instance setting Ethernet to port 28768.
		world.state["Ethernet"] = darwinServiceSetting{url: pacB, enabled: true}

		if err := restoreSystemProxyAtPort(context.Background(), selfProfile, stateA, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("restore A: %v", err)
		}
		assertDarwinState(t, world, map[string]darwinServiceSetting{
			"Wi-Fi":    initial["Wi-Fi"],
			"Ethernet": {url: pacB, enabled: true},
		})
		lease, ok := ReadSharedLease(leasePath)
		if !ok || lease.Owner != nil || lease.OriginalProxy == nil {
			t.Fatalf("expected original proxy preserved while another port active: %+v (exists=%v)", lease, ok)
		}
	})
}

func TestDarwinFailedApplyDoesNotRecordTakeoverEvidence(t *testing.T) {
	profile := KimiCodeProfile()
	pacURL := "http://127.0.0.1:28767" + profile.CanonicalPACPath
	services := []string{"Wi-Fi"}
	thirdParty := map[string]darwinServiceSetting{
		"Wi-Fi": {url: "https://office.example/office.pac", enabled: false},
	}

	t.Run("apply failure cannot later restore another instance", func(t *testing.T) {
		world := newFakeDarwinProxy(services, cloneDarwinState(thirdParty))
		world.failCommand = "/usr/sbin/networksetup -setautoproxystate " + shellQuote("Wi-Fi") + " on"
		root := t.TempDir()
		stateA := filepath.Join(root, "a")
		stateB := filepath.Join(root, "b")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		err := applySystemProxyAt(context.Background(), profile, stateA, pacURL, leasePath, world.runtime())
		if err == nil || !strings.Contains(err.Error(), "sysproxy_apply_failed") {
			t.Fatalf("expected sysproxy_apply_failed, got %v", err)
		}
		backupA := readSysProxyBackup(stateA)
		if backupA.TakenOver || backupA.Ownership != nil {
			t.Fatalf("failed apply must not record takeover evidence: %+v", backupA)
		}

		world.failCommand = ""
		if err := applySystemProxyAt(context.Background(), profile, stateB, pacURL, leasePath, world.runtime()); err != nil {
			t.Fatalf("instance B apply: %v", err)
		}
		txAfterB := world.transactionCalls
		leaseB, _ := ReadSharedLease(leasePath)

		if err := restoreSystemProxyAtPort(context.Background(), profile, stateA, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("failed instance A restore: %v", err)
		}
		if world.transactionCalls != txAfterB {
			t.Fatalf("failed instance A should not run restore transaction")
		}
		assertDarwinState(t, world, map[string]darwinServiceSetting{
			"Wi-Fi": {url: pacURL, enabled: true},
		})
		if gotLease, _ := ReadSharedLease(leasePath); !reflect.DeepEqual(gotLease, leaseB) {
			t.Fatalf("failed instance A modified B lease")
		}
	})

	t.Run("install path records evidence only on success", func(t *testing.T) {
		root := t.TempDir()
		ca := newCAStore(filepath.Join(root, "ca"), profile)
		if _, _, _, err := ca.ensureCA(); err != nil {
			t.Fatalf("ensureCA: %v", err)
		}
		certPath := ca.certPath()
		stateA := filepath.Join(root, "a")
		stateB := filepath.Join(root, "b")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		world := newFakeDarwinProxy(services, cloneDarwinState(thirdParty))
		world.failCommand = "/usr/sbin/networksetup -setautoproxystate " + shellQuote("Wi-Fi") + " on"
		uninstallCalls := 0
		conflict, err := installCATrustAndApplySystemProxyAt(
			context.Background(),
			profile,
			certPath,
			stateA,
			pacURL,
			leasePath,
			world.runtime(),
			func(context.Context, string) error { return nil },
			func(context.Context, string, string) error {
				uninstallCalls++
				return nil
			},
		)
		if conflict || err == nil || !strings.Contains(err.Error(), "sysproxy_apply_failed") {
			t.Fatalf("got conflict=%v err=%v, want sysproxy_apply_failed", conflict, err)
		}
		if uninstallCalls != 1 {
			t.Fatalf("uninstallCalls = %d, want 1", uninstallCalls)
		}
		if b := readSysProxyBackup(stateA); b.TakenOver || b.Ownership != nil {
			t.Fatalf("failed install path should not record takeover: %+v", b)
		}

		// Successful install path records takeover evidence and protects against instance B.
		world.failCommand = ""
		conflict, err = installCATrustAndApplySystemProxyAt(
			context.Background(),
			profile,
			certPath,
			stateA,
			pacURL,
			leasePath,
			world.runtime(),
			func(context.Context, string) error { return nil },
			func(context.Context, string, string) error { return nil },
		)
		if conflict || err != nil {
			t.Fatalf("install path apply: conflict=%v err=%v", conflict, err)
		}
		txAfterInstall := world.transactionCalls
		if err := restoreSystemProxyAtPort(context.Background(), profile, stateB, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("instance B restore: %v", err)
		}
		if world.transactionCalls != txAfterInstall {
			t.Fatalf("instance B should not touch install-path PAC")
		}
		if err := restoreSystemProxyAtPort(context.Background(), profile, stateA, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("instance A restore: %v", err)
		}
		assertDarwinState(t, world, thirdParty)
	})
}

func TestDarwinRestartAndLegacyUpgradeFallback(t *testing.T) {
	profile := KimiCodeProfile()
	siblingProfile := KimiWorkProfile()
	pacA := "http://127.0.0.1:28767" + profile.CanonicalPACPath
	pacSibling := "http://127.0.0.1:28766" + siblingProfile.CanonicalPACPath
	thirdParty := map[string]darwinServiceSetting{
		"Wi-Fi": {url: "https://office.example/office.pac", enabled: false},
	}

	t.Run("restart with new PID keeps restore ownership", func(t *testing.T) {
		world := newFakeDarwinProxy([]string{"Wi-Fi"}, cloneDarwinState(thirdParty))
		root := t.TempDir()
		stateA := filepath.Join(root, "a")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		if err := applySystemProxyAt(context.Background(), profile, stateA, pacA, leasePath, world.runtime()); err != nil {
			t.Fatalf("apply A: %v", err)
		}
		// Simulate process restart by rewriting both persisted PIDs to an old PID != os.Getpid().
		oldPID := os.Getpid() + 10000
		lease, ok := ReadSharedLease(leasePath)
		if !ok || lease.Owner == nil {
			t.Fatalf("missing lease")
		}
		lease.Owner.PID = oldPID
		if err := WriteSharedLease(leasePath, lease); err != nil {
			t.Fatalf("WriteSharedLease: %v", err)
		}
		backup := readSysProxyBackup(stateA)
		backup.Ownership.LeasePID = oldPID
		if err := writeSysProxyBackup(stateA, backup); err != nil {
			t.Fatalf("writeSysProxyBackup: %v", err)
		}

		if err := restoreSystemProxyAtPort(context.Background(), profile, stateA, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("restore after restart: %v", err)
		}
		assertDarwinState(t, world, thirdParty)
		if _, ok := ReadSharedLease(leasePath); ok {
			t.Fatalf("lease should be cleaned up after restarted owner restores")
		}
	})

	t.Run("upgrade from legacy backup enforces port and lease checks", func(t *testing.T) {
		original := []darwinServicePACBackup{
			{Service: "Wi-Fi", PreviousURL: thirdParty["Wi-Fi"].url, PreviousEnabled: false},
		}
		world := newFakeDarwinProxy([]string{"Wi-Fi"}, map[string]darwinServiceSetting{
			"Wi-Fi": {url: pacA, enabled: true},
		})
		root := t.TempDir()
		stateA := filepath.Join(root, "legacy-a")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		if err := writeSysProxyBackup(stateA, sysProxyBackup{DarwinServices: original}); err != nil {
			t.Fatalf("write legacy backup: %v", err)
		}
		if err := WriteSharedLease(leasePath, SharedLease{
			SchemaVersion: LeaseSchemaVersion,
			Owner:         &LeaseOwner{AppID: profile.AppID, AppName: profile.AppName, Port: 28767, PACURL: pacA},
			OriginalProxy: &SharedOriginalProxy{DarwinServices: original},
		}); err != nil {
			t.Fatalf("WriteSharedLease: %v", err)
		}

		// Wrong port with legacy backup must not touch anything.
		if err := restoreSystemProxyAtPort(context.Background(), profile, stateA, 28768, leasePath, world.runtime()); err != nil {
			t.Fatalf("legacy wrong-port restore: %v", err)
		}
		if world.transactionCalls != 0 {
			t.Fatalf("legacy wrong-port restore ran transaction")
		}

		// Foreign sibling lease with legacy backup must not touch anything.
		if err := WriteSharedLease(leasePath, SharedLease{
			SchemaVersion: LeaseSchemaVersion,
			Owner:         &LeaseOwner{AppID: siblingProfile.AppID, AppName: siblingProfile.AppName, Port: 28766, PACURL: pacSibling},
			OriginalProxy: &SharedOriginalProxy{DarwinServices: original},
		}); err != nil {
			t.Fatalf("WriteSharedLease sibling: %v", err)
		}
		if err := restoreSystemProxyAtPort(context.Background(), profile, stateA, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("legacy foreign-lease restore: %v", err)
		}
		if world.transactionCalls != 0 {
			t.Fatalf("legacy foreign-lease restore ran transaction")
		}

		// Restore matching self lease and port succeeds.
		if err := WriteSharedLease(leasePath, SharedLease{
			SchemaVersion: LeaseSchemaVersion,
			Owner:         &LeaseOwner{AppID: profile.AppID, AppName: profile.AppName, Port: 28767, PACURL: pacA},
			OriginalProxy: &SharedOriginalProxy{DarwinServices: original},
		}); err != nil {
			t.Fatalf("WriteSharedLease self: %v", err)
		}
		if err := restoreSystemProxyAtPort(context.Background(), profile, stateA, 28767, leasePath, world.runtime()); err != nil {
			t.Fatalf("legacy matching restore: %v", err)
		}
		assertDarwinState(t, world, thirdParty)
	})

	t.Run("downgrade compatibility preserves legacy backup and lease schema", func(t *testing.T) {
		world := newFakeDarwinProxy([]string{"Wi-Fi"}, cloneDarwinState(thirdParty))
		root := t.TempDir()
		stateA := filepath.Join(root, "a")
		leasePath := filepath.Join(root, "extbridge-lease.json")

		if err := applySystemProxyAt(context.Background(), profile, stateA, pacA, leasePath, world.runtime()); err != nil {
			t.Fatalf("apply A: %v", err)
		}
		raw, err := os.ReadFile(sysProxyBackupPath(stateA))
		if err != nil {
			t.Fatalf("ReadFile backup: %v", err)
		}
		var legacyView struct {
			DarwinServices []darwinServicePACBackup `json:"darwinServices,omitempty"`
		}
		if err := json.Unmarshal(raw, &legacyView); err != nil {
			t.Fatalf("legacy unmarshal: %v", err)
		}
		if len(legacyView.DarwinServices) != 1 || legacyView.DarwinServices[0].PreviousURL != thirdParty["Wi-Fi"].url {
			t.Fatalf("legacy view lost original third-party backup: %+v", legacyView.DarwinServices)
		}
		lease, ok := ReadSharedLease(leasePath)
		if !ok || lease.SchemaVersion != LeaseSchemaVersion {
			t.Fatalf("unexpected lease schema: %+v (exists=%v)", lease, ok)
		}
	})
}

func TestDarwinTakeoverRequiresDurableOwnership(t *testing.T) {
	profile := KimiCodeProfile()
	pacA := "http://127.0.0.1:28767" + profile.CanonicalPACPath
	pacB := "http://127.0.0.1:28768" + profile.CanonicalPACPath
	for _, combined := range []bool{false, true} {
		root := t.TempDir()
		leasePath := filepath.Join(root, "lease.json")
		world := newFakeDarwinProxy([]string{"Wi-Fi"}, map[string]darwinServiceSetting{"Wi-Fi": {}})
		ctx := context.Background()
		if err := applySystemProxyAt(ctx, profile, filepath.Join(root, "a"), pacA, leasePath, world.runtime()); err != nil {
			t.Fatal(err)
		}
		before, _ := ReadSharedLease(leasePath)
		tx := world.transactionCalls
		// The old PAC is already active. A new state directory cannot store its receipt.
		blocked := filepath.Join(root, "b")
		if err := os.WriteFile(blocked, []byte("file"), 0600); err != nil {
			t.Fatal(err)
		}
		var err error
		if combined {
			removed := false
			_, err = installCATrustAndApplySystemProxyAt(ctx, profile, blocked, blocked, pacB, leasePath, world.runtime(),
				func(context.Context, string) error { return nil },
				func(context.Context, string, string) error { removed = true; return nil })
			if !removed {
				t.Error("failed takeover left newly installed trust behind")
			}
		} else {
			err = applySystemProxyAt(ctx, profile, blocked, pacB, leasePath, world.runtime())
		}
		if err == nil || err.Error() != "sysproxy_backup_failed" {
			t.Fatalf("unexpected error: %v", err)
		}
		if world.transactionCalls != tx {
			t.Error("network changed before ownership was durable")
		}
		if after, _ := ReadSharedLease(leasePath); !reflect.DeepEqual(before, after) {
			t.Error("previous ownership lost")
		}
		assertDarwinState(t, world, map[string]darwinServiceSetting{"Wi-Fi": {url: pacA, enabled: true}})
	}
}

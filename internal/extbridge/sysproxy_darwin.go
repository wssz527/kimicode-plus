//go:build darwin

package extbridge

import (
	"context"
	"errors"
	"maps"
	"os"
	"os/exec"
	"slices"
	"strings"
	"sync"
	"time"

	"golang.org/x/sys/unix"
)

func readDarwinScutilProxy(ctx context.Context) string {
	if ctx == nil {
		ctx = context.Background()
	}
	runCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(runCtx, "/usr/sbin/scutil", "--proxy").Output()
	if err != nil {
		return ""
	}
	return string(out)
}

func detectSystemProxyChain(ctx context.Context, selfPort int) SystemProxyChain {
	_, _, chain := ParseScutilSystemProxy(readDarwinScutilProxy(ctx), selfPort)
	return chain
}

func darwinDefaultInterface(ctx context.Context) string {
	runCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(runCtx, "/sbin/route", "-n", "get", "default").Output()
	if err != nil {
		return ""
	}
	for _, line := range strings.Split(string(out), "\n") {
		k, v, ok := strings.Cut(strings.TrimSpace(line), ":")
		if ok && strings.EqualFold(strings.TrimSpace(k), "interface") {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func darwinTargetServices(ctx context.Context) ([]string, error) {
	runCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	out, err := exec.CommandContext(runCtx, "/usr/sbin/networksetup", "-listnetworkserviceorder").Output()
	if err != nil {
		return nil, err
	}
	svcs := ParseDarwinTargetServices(string(out), darwinDefaultInterface(ctx))
	return svcs, nil
}

func darwinServiceAutoProxy(ctx context.Context, service string) (string, bool, error) {
	runCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	out, err := exec.CommandContext(runCtx, "/usr/sbin/networksetup", "-getautoproxyurl", service).Output()
	if err != nil {
		return "", false, err
	}
	u, enabled := ParseDarwinAutoProxyOutput(string(out))
	return u, enabled, nil
}

type darwinServiceSetting struct {
	url     string
	enabled bool
}

type darwinServiceChange struct {
	service string
	before  darwinServiceSetting
	after   darwinServiceSetting
}

type darwinProxyRuntime struct {
	readScutil     func(context.Context) string
	targetServices func(context.Context) ([]string, error)
	readService    func(context.Context, string) (string, bool, error)
	probeSibling   func(context.Context, string, int) bool
	runTransaction func(context.Context, []string, []string, string, string) error
}

func defaultDarwinProxyRuntime() darwinProxyRuntime {
	return darwinProxyRuntime{
		readScutil:     readDarwinScutilProxy,
		targetServices: darwinTargetServices,
		readService:    darwinServiceAutoProxy,
		probeSibling:   ProbeSiblingAlive,
		runTransaction: runDarwinAdminTransaction,
	}
}

func inspectSystemProxy(ctx context.Context, profile Profile, port int) SystemProxyStatus {
	return inspectSystemProxyWithRuntime(ctx, profile, port, DefaultSharedLeasePath(), defaultDarwinProxyRuntime())
}

func inspectSystemProxyWithRuntime(ctx context.Context, profile Profile, port int, leasePath string, runtime darwinProxyRuntime) SystemProxyStatus {
	st := SystemProxyStatus{Supported: true}
	lease, _ := ReadSharedLease(leasePath)
	scutilOutput := ""
	if runtime.readScutil != nil {
		scutilOutput = runtime.readScutil(ctx)
	}
	pacEnabled, pacURL, chain := ParseScutilSystemProxy(scutilOutput, port)
	if chain.Active {
		st.ChainedProxy = chain.Summary
	}
	// Each service can have a different owner. Keep all signals so a
	// switch is explicit while cleanup remains limited to our own services.
	consider := func(raw string, enabled bool) {
		if raw == "" {
			return
		}
		cls := ClassifyPACURLWithProfile(profile, raw, port, &lease)
		if cls.Kind == PACOwnerSelf {
			if cls.MatchesOwnPort && (enabled || lease.OriginalProxy != nil) {
				st.OwnService = true
				st.ConfiguredURL = raw
				st.Active = st.Active || enabled
			} else if enabled && st.ConfiguredURL == "" {
				st.ConfiguredURL = raw
			}
			return
		}
		if !enabled {
			return
		}
		if st.ConfiguredURL == "" {
			st.ConfiguredURL = raw
		}
		switch cls.Kind {
		case PACOwnerSibling:
			if st.SiblingOwner == nil {
				st.SiblingOwner = cls.Sibling
				if runtime.probeSibling != nil {
					st.SiblingOwner.Alive = runtime.probeSibling(ctx, raw, cls.Port)
				}
			}
		case PACOwnerThirdParty:
			st.ConflictPAC = true
			st.ConflictPACURL = raw
		}
	}
	consider(pacURL, pacEnabled)
	if runtime.targetServices == nil || runtime.readService == nil {
		st.CheckError = "sysproxy_read_failed"
		return st
	}
	if svcs, err := runtime.targetServices(ctx); err != nil {
		st.CheckError = "sysproxy_read_failed"
	} else if len(svcs) > 0 {
		st.Services = svcs
		for _, svc := range svcs {
			u, en, readErr := runtime.readService(ctx, svc)
			if readErr != nil {
				st.CheckError = "sysproxy_read_failed"
				continue
			}
			consider(u, en)
		}
	}
	return st
}

func darwinSettingCommands(service string, setting darwinServiceSetting) []string {
	quotedService := shellQuote(service)
	if setting.url == "" {
		return []string{"/usr/sbin/networksetup -setautoproxystate " + quotedService + " off"}
	}
	state := "off"
	if setting.enabled {
		state = "on"
	}
	return []string{
		"/usr/sbin/networksetup -setautoproxyurl " + quotedService + " " + shellQuote(setting.url),
		"/usr/sbin/networksetup -setautoproxystate " + quotedService + " " + state,
	}
}

func darwinApplyCommands(changes []darwinServiceChange) []string {
	var lines []string
	for _, change := range changes {
		lines = append(lines, darwinSettingCommands(change.service, change.after)...)
	}
	return lines
}

func darwinRollbackCommands(changes []darwinServiceChange) []string {
	var lines []string
	for i := len(changes) - 1; i >= 0; i-- {
		lines = append(lines, darwinSettingCommands(changes[i].service, changes[i].before)...)
	}
	return lines
}

var (
	darwinLeaseStampMu       sync.Mutex
	lastDarwinLeaseUpdatedAt int64
)

func nextDarwinLeaseUpdatedAt(prevUpdatedAt int64) int64 {
	darwinLeaseStampMu.Lock()
	defer darwinLeaseStampMu.Unlock()
	now := time.Now().UnixMilli()
	if prevUpdatedAt >= now {
		now = prevUpdatedAt + 1
	}
	if lastDarwinLeaseUpdatedAt >= now {
		now = lastDarwinLeaseUpdatedAt + 1
	}
	lastDarwinLeaseUpdatedAt = now
	return now
}

func samePACURL(a, b string) bool {
	ta := strings.TrimSpace(a)
	tb := strings.TrimSpace(b)
	if ta == "" || tb == "" {
		return false
	}
	if strings.EqualFold(ta, tb) {
		return true
	}
	pa, portA, okA := parseLoopbackPACURL(ta)
	pb, portB, okB := parseLoopbackPACURL(tb)
	return okA && okB && portA == portB && strings.EqualFold(pa, pb)
}

func sortedDarwinBackups(original map[string]darwinServicePACBackup) []darwinServicePACBackup {
	if len(original) == 0 {
		return nil
	}
	out := make([]darwinServicePACBackup, 0, len(original))
	for _, svc := range slices.Sorted(maps.Keys(original)) {
		out = append(out, original[svc])
	}
	return out
}

func sharedLeaseUnreadable(leasePath string) bool {
	p := strings.TrimSpace(leasePath)
	if p == "" {
		return false
	}
	if _, err := os.Lstat(p); err != nil {
		return !errors.Is(err, os.ErrNotExist)
	}
	return true
}

type darwinRestoreScope struct {
	allowed        bool
	expectedPACURL string
	expectedPort   int
	legacy         bool
	ownership      *sysProxyOwnership
}

func leaseOwnerMatchesOwnership(profile Profile, owner *LeaseOwner, own *sysProxyOwnership, expURL string, expPort int) bool {
	if owner == nil || own == nil {
		return false
	}
	if owner.AppID != profile.AppID {
		return false
	}
	if expPort <= 0 || owner.Port != expPort {
		return false
	}
	if !samePACURL(owner.PACURL, expURL) {
		return false
	}
	if owner.UpdatedAt != own.LeaseUpdatedAt || owner.PID != own.LeasePID {
		return false
	}
	return true
}

func resolveDarwinRestoreScope(profile Profile, stateDir string, port int, lease SharedLease, hasLease bool, leasePath string, backup sysProxyBackup) darwinRestoreScope {
	profile = profile.Normalize()
	if !hasLease && sharedLeaseUnreadable(leasePath) {
		return darwinRestoreScope{}
	}

	var own *sysProxyOwnership
	legacy := false
	switch {
	case backup.TakenOver && backup.Ownership != nil:
		own = backup.Ownership
	case backup.SchemaVersion == 0 && len(backup.DarwinServices) > 0:
		legacy = true
	default:
		return darwinRestoreScope{}
	}

	if own != nil {
		if own.AppID != profile.AppID || own.StateDir == "" || own.LeasePID <= 0 || own.LeaseUpdatedAt <= 0 || !hasLease || lease.Owner == nil {
			return darwinRestoreScope{}
		}
		if own.StateDir != "" {
			if curDir := normalizeStateDir(stateDir); curDir == "" || own.StateDir != curDir {
				return darwinRestoreScope{}
			}
		}
		expURL := strings.TrimSpace(own.PACURL)
		expPort := own.Port
		if expPort <= 0 && expURL != "" {
			if _, parsedPort, ok := parseLoopbackPACURL(expURL); ok {
				expPort = parsedPort
			}
		}
		if expURL == "" || expPort <= 0 {
			return darwinRestoreScope{}
		}
		cls := ClassifyPACURLWithProfile(profile, expURL, expPort, &lease)
		if cls.Kind != PACOwnerSelf || !cls.MatchesOwnPort {
			return darwinRestoreScope{}
		}
		if port > 0 && expPort != port {
			return darwinRestoreScope{}
		}
		if hasLease && lease.Owner != nil {
			if !leaseOwnerMatchesOwnership(profile, lease.Owner, own, expURL, expPort) {
				return darwinRestoreScope{}
			}
		}
		return darwinRestoreScope{
			allowed:        true,
			expectedPACURL: expURL,
			expectedPort:   expPort,
			ownership:      own,
		}
	}

	expPort := port
	expURL := ""
	if hasLease && lease.Owner != nil {
		if lease.Owner.Scoped || (lease.Owner.AppID != "" && lease.Owner.AppID != profile.AppID) {
			return darwinRestoreScope{}
		}
		ownerURL := strings.TrimSpace(lease.Owner.PACURL)
		ownerPort := lease.Owner.Port
		if ownerPort <= 0 && ownerURL != "" {
			if _, parsedPort, ok := parseLoopbackPACURL(ownerURL); ok {
				ownerPort = parsedPort
			}
		}
		if port > 0 && ownerPort > 0 && ownerPort != port {
			return darwinRestoreScope{}
		}
		if ownerURL != "" {
			cls := ClassifyPACURLWithProfile(profile, ownerURL, port, &lease)
			if cls.Kind != PACOwnerSelf || !cls.MatchesOwnPort {
				return darwinRestoreScope{}
			}
			expURL = ownerURL
			if expPort <= 0 {
				expPort = cls.Port
			}
		} else if expPort <= 0 && ownerPort > 0 {
			expPort = ownerPort
		}
	}
	return darwinRestoreScope{
		allowed:        true,
		expectedPACURL: expURL,
		expectedPort:   expPort,
		legacy:         legacy,
	}
}

func matchesDarwinRestoreScope(raw string, cls PACClassification, scope darwinRestoreScope) bool {
	if cls.Kind != PACOwnerSelf {
		return false
	}
	if scope.expectedPort > 0 && !cls.MatchesOwnPort {
		return false
	}
	if scope.expectedPACURL != "" && !samePACURL(raw, scope.expectedPACURL) {
		return false
	}
	return true
}

func releaseDarwinSharedLeaseOwnership(leasePath string, profile Profile, scope darwinRestoreScope, clearOriginal bool) {
	if strings.TrimSpace(leasePath) == "" {
		return
	}
	profile = profile.Normalize()
	lease, ok := ReadSharedLease(leasePath)
	if !ok {
		return
	}
	if lease.Owner == nil && !clearOriginal {
		return
	}
	if lease.Owner != nil {
		if scope.ownership != nil {
			if !leaseOwnerMatchesOwnership(profile, lease.Owner, scope.ownership, scope.expectedPACURL, scope.expectedPort) {
				return
			}
		} else {
			if lease.Owner.Scoped || (lease.Owner.AppID != "" && lease.Owner.AppID != profile.AppID) {
				return
			}
			if scope.expectedPort > 0 && lease.Owner.Port > 0 && lease.Owner.Port != scope.expectedPort {
				return
			}
			if ownerURL := strings.TrimSpace(lease.Owner.PACURL); ownerURL != "" && scope.expectedPACURL != "" && !samePACURL(ownerURL, scope.expectedPACURL) {
				return
			}
		}
	}
	releaseSharedLeaseOwnership(leasePath, profile, clearOriginal)
}

// The caller holds the PAC lock. Persist both sides of the ownership check
// before changing any service, including handovers with no new original PAC.
func applyDarwinPlan(ctx context.Context, runtime darwinProxyRuntime, plan darwinProxyPlan, leasePath, stateDir string, profile Profile, pacURL string) error {
	failed := errors.New("sysproxy_backup_failed")
	profile = profile.Normalize()
	_, port, valid := parseLoopbackPACURL(pacURL)
	state := normalizeStateDir(stateDir)
	previous, exists := ReadSharedLease(leasePath)
	if !valid || port <= 0 || state == "" || strings.TrimSpace(leasePath) == "" || (!exists && sharedLeaseUnreadable(leasePath)) {
		return failed
	}
	var stamp int64
	if previous.Owner != nil {
		stamp = previous.Owner.UpdatedAt
	}
	owner := LeaseOwner{Scoped: true, AppID: profile.AppID, AppName: profile.AppName,
		Port: port, PACURL: pacURL, ModelPrefix: profile.ModelPrefix, PID: os.Getpid(), UpdatedAt: nextDarwinLeaseUpdatedAt(stamp)}
	priorBackup := readSysProxyBackup(stateDir)
	_, statErr := os.Lstat(sysProxyBackupPath(stateDir))
	backup := priorBackup
	backup.SchemaVersion = sysProxyBackupSchemaVersion
	backup.TakenOver = true
	backup.Ownership = &sysProxyOwnership{AppID: profile.AppID, PACURL: strings.TrimSpace(pacURL), Port: port,
		StateDir: state, LeasePID: owner.PID, LeaseUpdatedAt: owner.UpdatedAt}
	backup.DarwinServices = plan.originalServices
	if err := writeSysProxyBackup(stateDir, backup); err != nil {
		return failed
	}
	undoLocal := func() error {
		current := readSysProxyBackup(stateDir).Ownership
		if current == nil || *current != *backup.Ownership {
			return failed
		}
		if errors.Is(statErr, os.ErrNotExist) {
			return os.Remove(sysProxyBackupPath(stateDir))
		}
		return writeSysProxyBackup(stateDir, priorBackup)
	}
	lease := previous
	lease.SchemaVersion = LeaseSchemaVersion
	lease.Owner = &owner
	if err := WriteSharedLease(leasePath, lease); err != nil {
		_ = undoLocal()
		return failed
	}
	if err := executeDarwinChanges(ctx, runtime, plan.changes, "sysproxy_apply_cancelled", "sysproxy_apply_failed"); err != nil {
		// The system transaction rolled back. Never overwrite a newer owner.
		current, ok := ReadSharedLease(leasePath)
		if !ok || current.Owner == nil || *current.Owner != owner {
			return failed
		}
		var rollbackErr error
		if exists {
			current.Owner = previous.Owner
			rollbackErr = WriteSharedLease(leasePath, current)
		} else {
			rollbackErr = os.Remove(leasePath)
		}
		if undoLocal() != nil || rollbackErr != nil {
			return failed
		}
		return err
	}
	return nil
}

type darwinProxyPlan struct {
	changes             []darwinServiceChange
	originalServices    []darwinServicePACBackup
	siblingActive       bool
	otherInstanceActive bool
	skipRestore         bool
}

// An empty target restores our own services. Read all affected interfaces
// before writing backups or launching a single privileged transaction.
func buildDarwinProxyPlan(ctx context.Context, profile Profile, stateDir, target, leasePath string, runtime darwinProxyRuntime) (darwinProxyPlan, error) {
	var scope darwinRestoreScope
	if target == "" {
		lease, hasLease := ReadSharedLease(leasePath)
		backup := readSysProxyBackup(stateDir)
		scope = resolveDarwinRestoreScope(profile, stateDir, 0, lease, hasLease, leasePath, backup)
	}
	return buildDarwinProxyPlanWithScope(ctx, profile, stateDir, target, leasePath, scope, runtime)
}

func buildDarwinProxyPlanWithScope(ctx context.Context, profile Profile, stateDir, target, leasePath string, scope darwinRestoreScope, runtime darwinProxyRuntime) (darwinProxyPlan, error) {
	var plan darwinProxyPlan
	if target == "" && !scope.allowed {
		plan.skipRestore = true
		return plan, nil
	}
	services, err := runtime.targetServices(ctx)
	if err != nil {
		return plan, errors.New("sysproxy_read_failed")
	}
	if target != "" && len(services) == 0 {
		return plan, errors.New("sysproxy_no_network_service")
	}
	lease, readable := ReadSharedLease(leasePath)
	if target != "" && !readable && sharedLeaseUnreadable(leasePath) {
		return darwinProxyPlan{}, errors.New("sysproxy_backup_failed")
	}
	backup := readSysProxyBackup(stateDir)
	original := map[string]darwinServicePACBackup{}
	for _, item := range backup.DarwinServices {
		original[item.Service] = item
	}
	if lease.OriginalProxy != nil {
		for _, item := range lease.OriginalProxy.DarwinServices {
			original[item.Service] = item
		}
	}
	if target == "" {
		// A service may no longer be on the default route.
		for _, svc := range slices.Sorted(maps.Keys(original)) {
			if !slices.Contains(services, svc) {
				services = append(services, svc)
			}
		}
	}
	changed := false
	for _, svc := range services {
		raw, enabled, err := runtime.readService(ctx, svc)
		if err != nil {
			return darwinProxyPlan{}, errors.New("sysproxy_read_failed")
		}
		before := darwinServiceSetting{url: raw, enabled: enabled}
		after := darwinServiceSetting{url: target, enabled: target != ""}
		if target == "" {
			// A failed apply may have left our URL in a disabled service.
			cls := ClassifyPACURLWithProfile(profile, raw, scope.expectedPort, &lease)
			if cls.Kind == PACOwnerSibling {
				plan.siblingActive = true
			}
			if cls.Kind != PACOwnerSelf {
				continue
			}
			if !matchesDarwinRestoreScope(raw, cls, scope) {
				plan.otherInstanceActive = true
				continue
			}
			prev := original[svc]
			if ClassifyPACURLWithProfile(profile, prev.PreviousURL, 0, &lease).Kind == PACOwnerThirdParty {
				after = darwinServiceSetting{url: prev.PreviousURL, enabled: prev.PreviousEnabled}
			}
		} else {
			kind := ClassifyPACURLWithProfile(profile, raw, 0, &lease).Kind
			if enabled && kind == PACOwnerSibling && !handoverAllowed(ctx) {
				return darwinProxyPlan{}, errors.New("sysproxy_owner_changed")
			}
			if enabled && kind == PACOwnerThirdParty {
				return darwinProxyPlan{}, errors.New("sysproxy_conflict_pac")
			}
			if kind != PACOwnerSelf && kind != PACOwnerSibling {
				original[svc] = darwinServicePACBackup{Service: svc, PreviousURL: raw, PreviousEnabled: enabled}
				changed = true
			}
		}
		if before != after {
			plan.changes = append(plan.changes, darwinServiceChange{service: svc, before: before, after: after})
		}
	}
	plan.originalServices = sortedDarwinBackups(original)
	if changed {
		backup.SchemaVersion = sysProxyBackupSchemaVersion
		backup.DarwinServices = plan.originalServices
		if writeSysProxyBackup(stateDir, backup) != nil || saveOriginalProxy(leasePath, profile, SharedOriginalProxy{DarwinServices: backup.DarwinServices}) != nil {
			return darwinProxyPlan{}, errors.New("sysproxy_backup_failed")
		}
	}
	return plan, nil
}

func runDarwinAdminScript(ctx context.Context, script, cancelCode, failCode string) error {
	cmd := exec.CommandContext(ctx, "/usr/bin/osascript", "-e", darwinAdminScript(script))
	out, err := cmd.CombinedOutput()
	if err != nil {
		msg := strings.TrimSpace(string(out))
		if strings.Contains(strings.ToLower(msg), "user canceled") || strings.Contains(msg, "-128") {
			return errors.New(cancelCode)
		}
		if msg != "" {
			return errors.New(failCode + ": " + msg)
		}
		return errors.New(failCode)
	}
	return nil
}

func darwinTransactionScript(commands, rollback []string) string {
	var script strings.Builder
	script.WriteString("set -u\nstatus=0\n")
	for _, command := range commands {
		script.WriteString("if [ \"$status\" -eq 0 ]; then\n  ")
		script.WriteString(command)
		script.WriteString(" || status=$?\nfi\n")
	}
	if len(rollback) > 0 {
		script.WriteString("if [ \"$status\" -ne 0 ]; then\n")
		for _, command := range rollback {
			script.WriteString("  ")
			script.WriteString(command)
			script.WriteString(" || true\n")
		}
		script.WriteString("fi\n")
	}
	script.WriteString("exit \"$status\"\n")
	return script.String()
}

func runDarwinAdminTransaction(ctx context.Context, commands, rollback []string, cancelCode, failCode string) error {
	if len(commands) == 0 {
		return nil
	}
	return runDarwinAdminScript(ctx, darwinTransactionScript(commands, rollback), cancelCode, failCode)
}

func executeDarwinChanges(ctx context.Context, runtime darwinProxyRuntime, changes []darwinServiceChange, cancelCode, failCode string) error {
	if len(changes) == 0 {
		return nil
	}
	if runtime.runTransaction == nil {
		return runDarwinAdminTransaction(ctx, darwinApplyCommands(changes), darwinRollbackCommands(changes), cancelCode, failCode)
	}
	return runtime.runTransaction(ctx, darwinApplyCommands(changes), darwinRollbackCommands(changes), cancelCode, failCode)
}

func applySystemProxyAt(ctx context.Context, profile Profile, stateDir, pacURL, leasePath string, runtime darwinProxyRuntime) error {
	plan, err := buildDarwinProxyPlan(ctx, profile, stateDir, pacURL, leasePath, runtime)
	if err != nil {
		return err
	}
	return applyDarwinPlan(ctx, runtime, plan, leasePath, stateDir, profile, pacURL)
}

func applySystemProxy(ctx context.Context, profile Profile, stateDir, pacURL string) error {
	return applySystemProxyAt(ctx, profile, stateDir, pacURL, DefaultSharedLeasePath(), defaultDarwinProxyRuntime())
}

func restoreSystemProxyAtPort(ctx context.Context, profile Profile, stateDir string, port int, leasePath string, runtime darwinProxyRuntime) error {
	lease, hasLease := ReadSharedLease(leasePath)
	backup := readSysProxyBackup(stateDir)
	scope := resolveDarwinRestoreScope(profile, stateDir, port, lease, hasLease, leasePath, backup)
	if !scope.allowed {
		return nil
	}
	plan, err := buildDarwinProxyPlanWithScope(ctx, profile, stateDir, "", leasePath, scope, runtime)
	if err != nil {
		return err
	}
	if plan.skipRestore {
		return nil
	}
	if len(plan.changes) == 0 && plan.otherInstanceActive {
		return nil
	}
	if err := executeDarwinChanges(ctx, runtime, plan.changes, "sysproxy_restore_cancelled", "sysproxy_restore_failed"); err != nil {
		return err
	}
	removeSysProxyBackup(stateDir)
	releaseDarwinSharedLeaseOwnership(leasePath, profile, scope, !plan.siblingActive && !plan.otherInstanceActive)
	return nil
}

func restoreSystemProxyAt(ctx context.Context, profile Profile, stateDir, leasePath string, runtime darwinProxyRuntime) error {
	return restoreSystemProxyAtPort(ctx, profile, stateDir, 0, leasePath, runtime)
}

func restoreSystemProxy(ctx context.Context, profile Profile, stateDir string, port int) error {
	return restoreSystemProxyAtPort(ctx, profile, stateDir, port, DefaultSharedLeasePath(), defaultDarwinProxyRuntime())
}

// installCATrustAndApplySystemProxy validates the macOS PAC plan first so
// read/ownership errors fail before prompting for CA trust, installs the local
// CA in the active user GUI session (avoiding macOS trustd -60007 under
// osascript's non-GUI authtrampoline session), then applies macOS automatic
// proxy PAC. If applying PAC fails or is cancelled, the newly installed CA is
// rolled back so no orphaned trusted root remains.
func installCATrustAndApplySystemProxyAt(
	ctx context.Context,
	profile Profile,
	caCertPath, stateDir, pacURL, leasePath string,
	runtime darwinProxyRuntime,
	installCA func(context.Context, string) error,
	uninstallCA func(context.Context, string, string) error,
) (pacConflict bool, err error) {
	if err := ensureRegularFile(caCertPath); err != nil {
		return false, err
	}
	plan, err := buildDarwinProxyPlan(ctx, profile, stateDir, pacURL, leasePath, runtime)
	if err != nil {
		if err.Error() == "sysproxy_conflict_pac" {
			pacConflict = true
		} else {
			return false, err
		}
	}
	if err := installCA(ctx, caCertPath); err != nil {
		return false, err
	}
	if pacConflict {
		return true, nil
	}
	if err := applyDarwinPlan(ctx, runtime, plan, leasePath, stateDir, profile, pacURL); err != nil {
		if uninstallCA != nil {
			rollbackCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 15*time.Second)
			defer cancel()
			_ = uninstallCA(rollbackCtx, caCertPath, darwinCertSHA1Hex(caCertPath))
		}
		return false, err
	}
	return false, nil
}

func installCATrustAndApplySystemProxy(ctx context.Context, profile Profile, caCertPath, stateDir, pacURL string) (pacConflict bool, err error) {
	return installCATrustAndApplySystemProxyAt(
		ctx,
		profile,
		caCertPath,
		stateDir,
		pacURL,
		DefaultSharedLeasePath(),
		defaultDarwinProxyRuntime(),
		installCATrust,
		uninstallCATrust,
	)
}

// restoreSystemProxyAndUninstallCATrust clears any active PAC owned by this app
// (never touching a sibling app's PAC) and removes our local CA trust entry.
func restoreSystemProxyAndUninstallCATrust(ctx context.Context, profile Profile, caCertPath, sha1Hex, stateDir string, port int) error {
	if err := restoreSystemProxy(ctx, profile, stateDir, port); err != nil {
		return err
	}
	return uninstallCATrust(ctx, caCertPath, sha1Hex)
}

func systemProxySilentLifecycle() bool {
	return false
}

func tryLockPAC(fd uintptr) error { return unix.Flock(int(fd), unix.LOCK_EX|unix.LOCK_NB) }

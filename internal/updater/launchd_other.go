//go:build !darwin

package updater

import "errors"

var errLaunchdUnsupported = errors.New("当前系统不使用 launchd")

// defaultLaunchdManaged never reports a managed login item on platforms without
// launchd, so updates use the detached start path.
func defaultLaunchdManaged(string, string) bool { return false }

const launchdDefaultLabel = "com.user.enhanced-kimi.core-managed"

func defaultLaunchdServicePID(string) (int, error) { return 0, nil }

func (job supervisorJob) prepareRestartMarker() error { return nil }

func stopDetachedProcess(int) error { return nil }

type launchdSwapGuard struct{}

func (job supervisorJob) prepareLaunchdReplacement() (*launchdSwapGuard, error) { return nil, nil }
func (*launchdSwapGuard) markCoreUnloaded()                                     {}
func (*launchdSwapGuard) markCoreHealthy()                                      {}
func (*launchdSwapGuard) setAllowDeferRestore(bool)                             {}
func (*launchdSwapGuard) needsRestore() bool                                    { return false }
func (*launchdSwapGuard) restorePending() error                                 { return nil }
func (job supervisorJob) launchdStartFresh(*launchdSwapGuard) error {
	return errLaunchdUnsupported
}
func (job supervisorJob) stopAndConfirmLaunchdUnloaded(*launchdSwapGuard) (launchdStopOutcome, error) {
	return launchdStopUnloaded, nil
}
func prepareExecutableBeforeRename(string) (string, error) { return "", nil }

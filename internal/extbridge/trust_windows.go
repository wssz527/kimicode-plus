//go:build windows

package extbridge

import (
	"context"
	"errors"
	"os/exec"
	"regexp"
	"strings"
	"syscall"

	"golang.org/x/sys/windows"
)

var hex40 = regexp.MustCompile(`^[0-9A-Fa-f]{40}$`)

// This bridge is shared by two hosts and cannot import either host's platform package.
func certutilCommand(ctx context.Context, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, "certutil.exe", args...)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
	return cmd
}

// verifyCertTrusted checks read-only whether our CA is present in the Windows
// CurrentUser Root store. Requires no UAC and shows no console window.
func verifyCertTrusted(ctx context.Context, _ Profile, _ string, _ []byte, sha1Hex string) (bool, error) {
	if !hex40.MatchString(sha1Hex) {
		return false, nil
	}
	cmd := certutilCommand(ctx, "-user", "-verifystore", "Root", strings.ToUpper(sha1Hex))
	if err := cmd.Run(); err != nil {
		return false, nil
	}
	return true, nil
}

// installCATrust installs our local CA into the Windows CurrentUser Root store.
func installCATrust(ctx context.Context, caCertPath string) error {
	if err := ensureRegularFile(caCertPath); err != nil {
		return err
	}
	cmd := certutilCommand(ctx, "-user", "-addstore", "Root", caCertPath)
	out, err := cmd.CombinedOutput()
	if err != nil {
		msg := strings.TrimSpace(string(out))
		if strings.Contains(strings.ToLower(msg), "cancel") || strings.Contains(msg, "1223") {
			return errors.New("cert_install_cancelled")
		}
		if msg != "" {
			return errors.New("cert_install_failed: " + msg)
		}
		return errors.New("cert_install_failed")
	}
	return nil
}

// uninstallCATrust removes our local CA from the Windows CurrentUser Root store.
func uninstallCATrust(ctx context.Context, _ string, sha1Hex string) error {
	if !hex40.MatchString(sha1Hex) {
		return nil
	}
	cmd := certutilCommand(ctx, "-user", "-delstore", "Root", strings.ToUpper(sha1Hex))
	out, err := cmd.CombinedOutput()
	if err != nil {
		msg := strings.TrimSpace(string(out))
		if strings.Contains(strings.ToLower(msg), "not found") || strings.Contains(strings.ToLower(msg), "cannot find") {
			return nil
		}
		if msg != "" {
			return errors.New("cert_uninstall_failed: " + msg)
		}
		return errors.New("cert_uninstall_failed")
	}
	return nil
}

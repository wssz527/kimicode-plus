package credentials

import (
	"context"
	"database/sql"
	"errors"
	"strings"
)

const KimiAccountValueLimit = 64 << 10
const KimiAccountRefPrefix = "kimi-code-account/"
const KimiAccountRefMaxLen = 200

// KimiAccountVault stores encrypted Kimi Code subscription credential payloads
// under the shared Vault key in a dedicated table so plugin credential queries
// never list or access Kimi Code login tokens.
type KimiAccountVault struct{ vault *Vault }

func (v *Vault) KimiAccountStore() *KimiAccountVault { return &KimiAccountVault{vault: v} }

func (a *KimiAccountVault) Unlocked() bool {
	if a == nil || a.vault == nil {
		return false
	}
	return a.vault.Unlocked()
}

func validKimiAccountRef(ref string) bool {
	if len(ref) > KimiAccountRefMaxLen || !strings.HasPrefix(ref, KimiAccountRefPrefix) || len(ref) <= len(KimiAccountRefPrefix) {
		return false
	}
	if strings.Contains(ref, "..") {
		return false
	}
	return refPattern.MatchString(ref)
}

// ValidKimiAccountRef reports whether ref is a well-formed Kimi Code account
// vault reference (legacy unversioned or versioned immutable ref).
func ValidKimiAccountRef(ref string) bool {
	return validKimiAccountRef(ref)
}

// KimiAccountRefForVersion builds a vault reference for an account ID and
// optional credential version. Empty credentialVersion produces the legacy
// unversioned ref; non-empty credentialVersion produces an immutable versioned
// ref suitable for write-before-CAS updates.
func KimiAccountRefForVersion(id, credentialVersion string) (string, error) {
	trimmedID := strings.TrimSpace(id)
	if trimmedID == "" || trimmedID != id || strings.ContainsAny(trimmedID, `/\`) || strings.Contains(trimmedID, "..") {
		return "", errors.New("invalid kimi account id")
	}
	trimmedVer := strings.TrimSpace(credentialVersion)
	if trimmedVer == "" {
		if credentialVersion != "" {
			return "", errors.New("invalid kimi account credential version")
		}
		ref := KimiAccountRefPrefix + trimmedID
		if !validKimiAccountRef(ref) {
			return "", errors.New("invalid kimi account credential ref")
		}
		return ref, nil
	}
	if trimmedVer != credentialVersion || strings.ContainsAny(trimmedVer, `/\`) || strings.Contains(trimmedVer, "..") {
		return "", errors.New("invalid kimi account credential version")
	}
	ref := KimiAccountRefPrefix + trimmedID + "/" + trimmedVer
	if !validKimiAccountRef(ref) {
		return "", errors.New("invalid kimi account credential ref")
	}
	return ref, nil
}

func (a *KimiAccountVault) Exists(ctx context.Context, ref string) (bool, error) {
	if a == nil || a.vault == nil {
		return false, ErrUnavailable
	}
	if !validKimiAccountRef(ref) {
		return false, errors.New("invalid kimi account credential ref")
	}
	v := a.vault
	var one int
	err := v.db.QueryRowContext(ctx, `SELECT 1 FROM vault_kimi_accounts WHERE ref=?`, ref).Scan(&one)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (a *KimiAccountVault) Put(ctx context.Context, ref string, value []byte) error {
	if a == nil || a.vault == nil {
		return ErrUnavailable
	}
	if !validKimiAccountRef(ref) || len(value) == 0 {
		return errors.New("invalid kimi account credential")
	}
	if len(value) > KimiAccountValueLimit {
		return ErrTooLarge
	}
	v := a.vault
	return v.withCipherKey(func(key []byte) error {
		data, err := seal(key, value, ref)
		if err != nil {
			return err
		}
		_, err = v.db.ExecContext(ctx, `INSERT INTO vault_kimi_accounts(ref,value) VALUES(?,?) ON CONFLICT(ref) DO UPDATE SET value=excluded.value`, ref, data)
		return err
	})
}

func (a *KimiAccountVault) Get(ctx context.Context, ref string) ([]byte, error) {
	if a == nil || a.vault == nil {
		return nil, ErrUnavailable
	}
	if !validKimiAccountRef(ref) {
		return nil, errors.New("invalid kimi account credential ref")
	}
	v := a.vault
	if !v.Unlocked() {
		return nil, ErrLocked
	}
	var data []byte
	err := v.db.QueryRowContext(ctx, `SELECT value FROM vault_kimi_accounts WHERE ref=?`, ref).Scan(&data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	var opened []byte
	err = v.withCipherKey(func(key []byte) error {
		var openErr error
		opened, openErr = open(key, data, ref)
		return openErr
	})
	if err != nil {
		return nil, err
	}
	return opened, nil
}

func (a *KimiAccountVault) Delete(ctx context.Context, ref string) error {
	if a == nil || a.vault == nil {
		return ErrUnavailable
	}
	if !validKimiAccountRef(ref) {
		return errors.New("invalid kimi account credential ref")
	}
	v := a.vault
	if !v.Unlocked() {
		return ErrLocked
	}
	_, err := v.db.ExecContext(ctx, `DELETE FROM vault_kimi_accounts WHERE ref=?`, ref)
	return err
}

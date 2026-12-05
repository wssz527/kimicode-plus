package plugins

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"sort"
	"sync"

	"enhancedkimi/internal/pluginpackage"
)

// OfficialDigests is the build-time allowlist of official plugin content. The
// digest is SHA-256 over the directory's relative paths and bytes, so it changes
// when any shipped file changes. Values are the digest an installed copy must
// reproduce for its v2 capabilities to stay effective.
type OfficialDigests func() (map[string]string, error)

// OfficialDigestSets is the versioned form of OfficialDigests: plugin id →
// {manifest version → accepted directory digests}. One plugin may list several
// digests, and one digest may be pinned to a version, because an upgrade can
// change both the content and the version at once. A pinned digest only blesses
// an install whose manifest still claims that version, so a historic value can
// never bless unrelated content.
type OfficialDigestSets func() (map[string]map[string][]string, error)

// WithOfficial attaches the single-digest allowlist to the manager. The core
// injects it so this package never imports the bundle.
func WithOfficial(load OfficialDigests) Option {
	return func(o *Options) { o.Official = load }
}

// WithOfficialSets attaches the versioned multi-digest allowlist. It supersedes
// WithOfficial when both are set: the manager accepts a digest that appears in
// either table. The core injects the official sets so a v0.2.14 upgrade keeps
// its already-installed plugins privileged alongside the current digests.
func WithOfficialSets(load OfficialDigestSets) Option {
	return func(o *Options) { o.OfficialSets = load }
}

// ContentDigest hashes one plugin directory. Paths are sorted and both the path
// and the byte length are fed in, which keeps `a/b` from colliding with a file
// named `a` followed by `b`. It is the single canonical form used for both the
// bundled allowlist and an installed directory.
func ContentDigest(files map[string][]byte) string {
	names := make([]string, 0, len(files))
	for name := range files {
		if pluginpackage.IsRuntimeFile(name) {
			names = append(names, name)
		}
	}
	sort.Strings(names)
	digest := sha256.New()
	for _, name := range names {
		data := files[name]
		fmt.Fprintf(digest, "%s\x00%d\x00", name, len(data))
		digest.Write(data)
	}
	return hex.EncodeToString(digest.Sum(nil))
}

// DirDigest hashes an installed plugin directory with the same canonical form as
// ContentDigest. Symbolic links and non-regular files make the directory
// unverifiable, so they fail instead of being skipped.
func DirDigest(dir string) (string, error) {
	return directoryDigest(dir, nil, true)
}

func localDirectoryDigest(dir string) (string, error) {
	return directoryDigest(dir, nil, false)
}

type servedModule struct {
	name string
	data []byte
}

// officialDigestSet is the one-time-loaded official allowlist. It is held
// behind an atomic pointer rather than directly on the Manager so a test that
// swaps the injected loader can invalidate it without recreating the manager.
// Both tables load in the same pass: the flat map answers the unversioned
// "current digest" lookup, the versioned map answers lookups that must respect
// the installed manifest's version.
type officialDigestSet struct {
	once    sync.Once
	digests map[string]string
	sets    map[string]map[string][]string
}

func directoryDigest(dir string, module *servedModule, runtimeOnly bool) (string, error) {
	root, err := openPluginRoot(dir)
	if err != nil {
		return "", err
	}
	defer root.Close()
	var names []string
	err = fs.WalkDir(root.FS(), ".", func(name string, entry fs.DirEntry, walkErr error) error {
		if walkErr != nil {
			return walkErr
		}
		if !entry.IsDir() {
			if !entry.Type().IsRegular() {
				return fmt.Errorf("插件目录含非普通文件：%s", name)
			}
			if !runtimeOnly || pluginpackage.IsRuntimeFile(name) {
				names = append(names, name)
			}
		}
		return nil
	})
	if err != nil {
		return "", err
	}
	if len(names) == 0 {
		return "", errors.New("插件目录为空")
	}
	sort.Strings(names)
	digest := sha256.New()
	for _, name := range names {
		// Verify the source returned to the renderer, even if the file changed again after it was read.
		if module != nil && name == module.name {
			fmt.Fprintf(digest, "%s\x00%d\x00", name, len(module.data))
			digest.Write(module.data)
			continue
		}
		file, info, err := openPluginFile(root, name)
		if err != nil {
			return "", err
		}
		fmt.Fprintf(digest, "%s\x00%d\x00", name, info.Size())
		_, copyErr := io.CopyN(digest, file, info.Size())
		var extra [1]byte
		_, endErr := file.Read(extra[:])
		file.Close()
		if copyErr != nil || endErr != io.EOF {
			return "", fmt.Errorf("校验时插件文件已变更：%s", name)
		}
	}
	return hex.EncodeToString(digest.Sum(nil)), nil
}

// officialForEntry checks the installed copy against either the compiled
// official allowlist (flat current digests or version-pinned historic digests)
// or a verified Ed25519-signed official plugin manifest.
//
// The verdict is always recomputed from the bytes on disk: the allowlist cache
// only avoids re-deriving the compiled tables, which cannot change at runtime.
// Caching the verdict itself would let a modified file inherit its predecessor's
// privileges, because the metadata a cache could compare (names, sizes, mtimes)
// is under the same attacker's control as the content it stands for.
func (m *Manager) officialForEntry(item entry, module *servedModule) bool {
	if item.source != SourceBundled {
		return false
	}
	for _, expected := range m.officialCandidates(item.manifest, item.source) {
		if digestMatches(item.dir, expected, module) {
			return true
		}
	}
	if expected := m.signedOfficialDigest(item); expected != "" && digestMatches(item.dir, expected, module) {
		return true
	}
	return false
}

// officialAllowlist loads the official digest tables once: the flat single-
// digest allowlist and the versioned multi-digest sets. The pointer is swapped
// by invalidateOfficialDigestCache, which is what keeps a hot update or a
// test-supplied loader from being pinned to the first answer forever.
func (m *Manager) officialAllowlist() map[string]string {
	if m.officialDigests == nil && m.officialDigestSets == nil {
		return nil
	}
	set := m.officialSet.Load()
	if set == nil {
		fresh := &officialDigestSet{}
		if !m.officialSet.CompareAndSwap(nil, fresh) {
			set = m.officialSet.Load()
		} else {
			set = fresh
		}
	}
	if set == nil {
		return nil
	}
	set.once.Do(func() {
		if m.officialDigests != nil {
			if flat, err := m.officialDigests(); err == nil && len(flat) > 0 {
				set.digests = flat
			}
		}
		if m.officialDigestSets != nil {
			if sets, err := m.officialDigestSets(); err == nil && len(sets) > 0 {
				set.sets = sets
			}
		}
	})
	return set.digests
}

// officialSets exposes the versioned allowlist, loading it on the same terms as
// officialAllowlist. A nil result means no versioned table was injected or its
// loader failed, in which case only the flat table applies.
func (m *Manager) officialSets() map[string]map[string][]string {
	m.officialAllowlist()
	set := m.officialSet.Load()
	if set == nil {
		return nil
	}
	return set.sets
}

func (m *Manager) invalidateOfficialDigestCache() {
	m.officialSet.Store(&officialDigestSet{})
}

func (m *Manager) officialDigest(manifest Manifest, source string) string {
	if source != SourceBundled {
		return ""
	}
	// The versioned table is authoritative when present: every digest it lists is
	// pinned to the manifest version that shipped it, so a historic value can
	// never bless content under a different version.
	if versions := m.officialVersionDigests(manifest.ID); versions != nil {
		if digests := versions[manifest.Version]; len(digests) > 0 {
			return digests[0]
		}
		return ""
	}
	if allowlist := m.officialAllowlist(); allowlist != nil {
		return allowlist[manifest.ID]
	}
	return ""
}

// officialCandidates returns every compiled digest the installed manifest may
// match, current first and historic (version-pinned) after.
func (m *Manager) officialCandidates(manifest Manifest, source string) []string {
	if source != SourceBundled {
		return nil
	}
	var out []string
	if allowlist := m.officialAllowlist(); allowlist != nil {
		if digest := allowlist[manifest.ID]; digest != "" {
			out = append(out, digest)
		}
	}
	if versions := m.officialVersionDigests(manifest.ID); versions != nil {
		out = append(out, versions[manifest.Version]...)
	}
	return out
}

// officialVersionDigests returns the version → digests table for one plugin.
func (m *Manager) officialVersionDigests(id string) map[string][]string {
	sets := m.officialSets()
	if sets == nil {
		return nil
	}
	return sets[id]
}

func (m *Manager) signedOfficialDigest(item entry) string {
	if item.source != SourceBundled || len(item.officialManifest) == 0 || len(m.officialKeys) == 0 {
		return ""
	}
	catalog, err := VerifySignedPluginManifest(item.officialManifest, m.officialKeys)
	if err != nil {
		return ""
	}
	entryMeta, ok := catalog.Find(item.manifest.ID)
	if !ok || entryMeta.Version != item.manifest.Version {
		return ""
	}
	if m.bundled != nil {
		if set, err := m.bundled(); err == nil {
			if files, exists := set[item.manifest.ID]; exists {
				if bundledM, mErr := bundledManifest(item.manifest.ID, files); mErr == nil {
					if newerVersion(bundledM.Version, item.manifest.Version) {
						return ""
					}
				}
			}
		}
	}
	return entryMeta.ContentDigest
}

func digestMatches(dir, expected string, module *servedModule) bool {
	if expected == "" || module != nil && !pluginpackage.IsRuntimeFile(module.name) {
		return false
	}
	actual, err := directoryDigest(dir, module, true)
	return err == nil && actual == expected
}

func (m *Manager) privilegeIntact(item entry) bool {
	return m.privilegeIntactForModule(item, nil)
}

func (m *Manager) privilegeIntactForModule(item entry, module *servedModule) bool {
	switch item.source {
	case SourceBundled:
		return m.officialForEntry(item, module)
	case SourceLocal:
		actual, err := directoryDigest(item.dir, module, false)
		return err == nil && actual == item.installDigest
	}
	return false
}

func (m *Manager) verifyPrivilege(item entry) error {
	if !m.privilegeIntact(item) {
		return privilegeDenied()
	}
	return nil
}

func privilegeDenied() error {
	return apiError(http.StatusForbidden, "PLUGIN_PRIVILEGE_DENIED", "插件文件与已验证的安装摘要不一致，请重新安装插件")
}

package main

import (
	"archive/zip"
	"bytes"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"enhancedkimi/internal/pluginpackage"
	"enhancedkimi/internal/plugins"
	"enhancedkimi/internal/webassets"
	bundledPlugins "enhancedkimi/plugins"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	var err error
	switch os.Args[1] {
	case "keygen":
		err = runKeygen(os.Args[2:])
	case "package":
		err = runPackage(os.Args[2:])
	case "verify":
		err = runVerify(os.Args[2:])
	case "verify-manifest":
		err = runVerifyManifest(os.Args[2:])
	default:
		usage()
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintf(os.Stderr, "plugin-release: %v\n", err)
		os.Exit(1)
	}
}

func usage() {
	fmt.Fprintln(os.Stderr, "Usage: plugin-release <keygen|package|verify|verify-manifest> [flags]")
}

func runKeygen(args []string) error {
	fs := flag.NewFlagSet("keygen", flag.ContinueOnError)
	outPath := fs.String("out", "", "Path to write base64-encoded Ed25519 private seed (0600)")
	keyID := fs.String("key-id", plugins.DefaultOfficialKeyID, "Key identifier")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*outPath) == "" {
		return errors.New("--out is required so the private key is never printed to stdout")
	}
	pub, priv, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return err
	}
	seedEncoded := base64.StdEncoding.EncodeToString(priv.Seed()) + "\n"
	if err := os.MkdirAll(filepath.Dir(*outPath), 0o700); err != nil {
		return err
	}
	if err := os.WriteFile(*outPath, []byte(seedEncoded), 0o600); err != nil {
		return err
	}
	pubEncoded := base64.StdEncoding.EncodeToString(pub)
	fmt.Printf("keyId=%s\npublicKey=%s\nprivateKeyFile=%s\n", strings.TrimSpace(*keyID), pubEncoded, *outPath)
	return nil
}

func runPackage(args []string) error {
	fs := flag.NewFlagSet("package", flag.ContinueOnError)
	outDir := fs.String("out", "dist/plugins-release", "Output directory for signed manifest and plugin zip archives")
	pluginsDir := fs.String("plugins-dir", "plugins", "Repository directory holding the official plugin folders")
	keyID := fs.String("key-id", plugins.DefaultOfficialKeyID, "Signing key identifier")
	keyEnv := fs.String("key-env", "PLUGIN_SIGNING_PRIVATE_KEY", "Environment variable holding base64 Ed25519 private seed")
	keyFile := fs.String("key-file", "", "Optional file holding base64 Ed25519 private seed (overrides --key-env)")
	minCore := fs.String("min-core", "", "Minimum KimiCode+ core version required by these plugin packages")
	notes := fs.String("notes", "", "Release notes for a newly packaged host UI")
	publishedAt := fs.String("published-at", "", "RFC3339 timestamp for publishedAt/generatedAt (defaults to current UTC time)")
	hostUIDir := fs.String("host-ui-dir", "", "Optional directory containing the host UI enhancement package (renderer.js, provider_enhance.js, host/enhancement.js, host/enhancement.css)")
	hostUIVersion := fs.String("host-ui-version", "", "Version recorded for the host UI package (required with --host-ui-dir)")
	hostUIMinCore := fs.String("host-ui-min-core", "", "Minimum core version recorded for the host UI package")
	preserveHostUIFrom := fs.String("preserve-host-ui-from", "", "Optional path to an existing signed plugins-manifest.json whose verified hostUi entry (and sibling archive if present) is preserved when --host-ui-dir is omitted")
	if err := fs.Parse(args); err != nil {
		return err
	}

	privKey, err := loadPrivateKey(*keyFile, *keyEnv)
	if err != nil {
		return err
	}
	stamp := strings.TrimSpace(*publishedAt)
	if stamp == "" {
		stamp = time.Now().UTC().Format(time.RFC3339)
	}
	bundled, pluginNotes, err := bundledPlugins.LoadDiskPluginsWithNotes(*pluginsDir)
	if err != nil {
		return fmt.Errorf("load official plugins from %s: %w", *pluginsDir, err)
	}
	if err := bundledPlugins.CheckOfficialIDSet(bundled); err != nil {
		return fmt.Errorf("plugin set under %s does not match the official catalog: %w", *pluginsDir, err)
	}
	var hostUI *hostUIPackage
	if strings.TrimSpace(*hostUIDir) != "" {
		if strings.TrimSpace(*preserveHostUIFrom) != "" {
			return errors.New("--host-ui-dir and --preserve-host-ui-from cannot both be set")
		}
		hostUI, err = loadHostUIPackage(strings.TrimSpace(*hostUIDir), strings.TrimSpace(*hostUIVersion), strings.TrimSpace(*hostUIMinCore), strings.TrimSpace(*notes), stamp)
		if err != nil {
			return err
		}
	} else if strings.TrimSpace(*hostUIVersion) != "" || strings.TrimSpace(*hostUIMinCore) != "" {
		return errors.New("--host-ui-version/--host-ui-min-core require --host-ui-dir")
	} else if strings.TrimSpace(*preserveHostUIFrom) != "" {
		verifyKeys := bundledPlugins.OfficialPublicKeys()
		if pub, ok := privKey.Public().(ed25519.PublicKey); ok && strings.TrimSpace(*keyID) != "" {
			verifyKeys[strings.TrimSpace(*keyID)] = pub
		}
		hostUI, err = loadPreservedHostUIPackage(strings.TrimSpace(*preserveHostUIFrom), verifyKeys)
		if err != nil {
			return err
		}
	}
	if err := packagePlugins(bundled, hostUI, *outDir, strings.TrimSpace(*keyID), privKey, strings.TrimSpace(*minCore), pluginNotes, stamp); err != nil {
		return err
	}
	fmt.Printf("Packaged %d official plugins into %s\n", len(bundled), *outDir)
	if hostUI != nil {
		fmt.Printf("Packaged host UI %s as %s\n", hostUI.version, hostUI.archiveName)
	}
	return nil
}

// hostUIPackage holds the validated host UI enhancement payload and the catalog
// metadata derived from it.
type hostUIPackage struct {
	version       string
	minCore       string
	archiveName   string
	archiveBytes  []byte
	archiveSHA256 string
	contentDigest string
	hostVersions  []string
	publishedAt   string
	releaseNotes  string
}

// Use the installed client's exact allowlist, bounds and content digest checks
// for both new and preserved Host UI bundles.
func verifiedHostUIArchive(dir string, entry *plugins.OfficialHostUIEntry) ([]byte, error) {
	data, err := os.ReadFile(filepath.Join(dir, entry.Archive))
	if err != nil {
		return nil, fmt.Errorf("read host UI archive %s: %w", entry.Archive, err)
	}
	if int64(len(data)) != entry.ArchiveBytes || webassets.SHA256(data) != entry.ArchiveSHA256 {
		return nil, fmt.Errorf("host UI archive %s size or sha256 mismatch", entry.Archive)
	}
	if _, err := webassets.ExtractHostUIArchive(data, webassets.HostUIFiles(), entry.ContentDigest); err != nil {
		return nil, fmt.Errorf("host UI archive %s failed strict client unpack check: %w", entry.Archive, err)
	}
	return data, nil
}

func loadHostUIPackage(dir, version, minCore, notes, publishedAt string) (*hostUIPackage, error) {
	dir = strings.TrimRight(dir, "/")
	if version == "" {
		return nil, errors.New("--host-ui-version is required with --host-ui-dir")
	}
	if !plugins.IsValidHostUIVersion(version) {
		return nil, fmt.Errorf("invalid --host-ui-version %q", version)
	}
	minCore = strings.TrimSpace(minCore)
	if minCore == "" {
		return nil, errors.New("--host-ui-min-core is required with --host-ui-dir")
	}
	if !plugins.IsValidCoreVersion(minCore) {
		return nil, fmt.Errorf("invalid --host-ui-min-core %q", minCore)
	}
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		return nil, fmt.Errorf("--host-ui-dir %q is not a readable directory", dir)
	}
	requiredHostUIFiles := webassets.HostUIFiles()
	files := make(map[string][]byte, len(requiredHostUIFiles))
	var total int64
	for _, name := range requiredHostUIFiles {
		file := filepath.Join(dir, filepath.FromSlash(name))
		info, err := os.Lstat(file)
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 || info.Size() > webassets.MaxHostUIFileBytes {
			return nil, fmt.Errorf("host UI file %s is missing, empty, non-regular or too large", name)
		}
		total += info.Size()
		if total > webassets.MaxHostUIExtractedBytes {
			return nil, errors.New("host UI exceeds extracted size limit")
		}
		data, readErr := os.ReadFile(file)
		if readErr != nil {
			return nil, fmt.Errorf("host UI package is missing %s", name)
		}
		files[name] = data
	}
	archive, err := buildDeterministicPluginZip(files)
	if err != nil {
		return nil, fmt.Errorf("zip host UI package: %w", err)
	}
	if int64(len(archive)) > webassets.MaxHostUIArchiveBytes {
		return nil, fmt.Errorf("host UI archive exceeds %d byte limit", webassets.MaxHostUIArchiveBytes)
	}
	sum := sha256.Sum256(archive)
	return &hostUIPackage{
		version:       version,
		minCore:       minCore,
		archiveName:   fmt.Sprintf("host-ui-%s.zip", version),
		archiveBytes:  archive,
		archiveSHA256: hex.EncodeToString(sum[:]),
		contentDigest: plugins.ContentDigest(files),
		hostVersions:  []string{"1.*"},
		publishedAt:   publishedAt,
		releaseNotes:  notes,
	}, nil
}

// loadPreservedHostUIPackage verifies an existing signed plugins-manifest.json
// and carries forward its validated hostUi entry and sibling zip archive so
// plugin-only releases never drop an already-published host-ui bundle.
func loadPreservedHostUIPackage(manifestPath string, keys map[string]ed25519.PublicKey) (*hostUIPackage, error) {
	raw, err := os.ReadFile(manifestPath)
	if err != nil {
		return nil, fmt.Errorf("read --preserve-host-ui-from %q: %w", manifestPath, err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, keys)
	if err != nil {
		return nil, fmt.Errorf("verify --preserve-host-ui-from %q: %w", manifestPath, err)
	}
	if catalog.HostUI == nil {
		return nil, nil
	}
	entry := catalog.HostUI
	archiveBytes, err := verifiedHostUIArchive(filepath.Dir(manifestPath), entry)
	if err != nil {
		return nil, fmt.Errorf("preserved host UI: %w", err)
	}
	return &hostUIPackage{
		version:       entry.Version,
		minCore:       entry.MinCoreVersion,
		archiveName:   entry.Archive,
		archiveBytes:  archiveBytes,
		archiveSHA256: entry.ArchiveSHA256,
		contentDigest: entry.ContentDigest,
		hostVersions:  append([]string(nil), entry.HostVersions...),
		publishedAt:   entry.PublishedAt,
		releaseNotes:  entry.ReleaseNotes,
	}, nil
}

// legacyV0214ManifestKeys freezes the exact plugin.json top-level fields that
// v0.2.14 accepts under json.Decoder.DisallowUnknownFields().
var legacyV0214ManifestKeys = map[string]bool{
	"id":             true,
	"name":           true,
	"version":        true,
	"apiVersion":     true,
	"description":    true,
	"author":         true,
	"license":        true,
	"hostVersions":   true,
	"entry":          true,
	"capabilities":   true,
	"minCoreVersion": true,
	"upstream":       true,
}

var legacyV0214EntryKeys = map[string]bool{
	"renderer": true,
	"settings": true,
}

var legacyV0214UpstreamKeys = map[string]bool{
	"repo":    true,
	"commit":  true,
	"license": true,
}

func nestedObjectKeysAllowed(raw json.RawMessage, allowed map[string]bool) bool {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		return true
	}
	var obj map[string]json.RawMessage
	if err := json.Unmarshal(trimmed, &obj); err != nil {
		return false
	}
	for k := range obj {
		if !allowed[k] {
			return false
		}
	}
	return true
}

func isLegacyV0214Manifest(rawManifest []byte, manifest plugins.Manifest) bool {
	if !plugins.IsLegacyV0214Capabilities(manifest.CapabilityNames()) {
		return false
	}
	if manifest.Contributes != nil || len(manifest.ActivationEvents) > 0 {
		return false
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(rawManifest, &fields); err != nil {
		return false
	}
	for key := range fields {
		if !legacyV0214ManifestKeys[key] {
			return false
		}
	}
	if rawEntry, ok := fields["entry"]; ok && !nestedObjectKeysAllowed(rawEntry, legacyV0214EntryKeys) {
		return false
	}
	if rawUpstream, ok := fields["upstream"]; ok && !nestedObjectKeysAllowed(rawUpstream, legacyV0214UpstreamKeys) {
		return false
	}
	return true
}

func loadPrivateKey(keyFile, keyEnv string) (ed25519.PrivateKey, error) {
	var raw string
	if strings.TrimSpace(keyFile) != "" {
		data, err := os.ReadFile(strings.TrimSpace(keyFile))
		if err != nil {
			return nil, fmt.Errorf("read private key file: %w", err)
		}
		raw = string(data)
	} else {
		raw = os.Getenv(strings.TrimSpace(keyEnv))
		if strings.TrimSpace(raw) == "" {
			return nil, fmt.Errorf("signing key missing: set %s or pass --key-file", keyEnv)
		}
	}
	return plugins.ParseOfficialPrivateKey(raw)
}

func packagePlugins(
	bundled map[string]map[string][]byte,
	hostUI *hostUIPackage,
	outDir string,
	keyID string,
	privKey ed25519.PrivateKey,
	minCore string,
	notes map[string]string,
	publishedAt string,
) error {
	if len(bundled) == 0 {
		return errors.New("no bundled plugins found")
	}
	if err := os.MkdirAll(outDir, 0o700); err != nil {
		return err
	}
	ids := make([]string, 0, len(bundled))
	for id := range bundled {
		ids = append(ids, id)
	}
	sort.Strings(ids)

	// A legacy entry declares only capabilities v0.2.14 already knows, so it
	// stays in `plugins` where every client can read it. Anything else — a
	// future capability name, for instance — moves to `extendedPlugins`: an old
	// client ignores the whole array (standard json.Unmarshal drops unknown
	// fields), while the signature still covers it for new clients.
	legacyEntries := make([]plugins.OfficialPluginEntry, 0, len(ids))
	extendedEntries := make([]plugins.OfficialPluginEntry, 0)
	for _, id := range ids {
		files := bundled[id]
		rawManifest, ok := files["plugin.json"]
		if !ok {
			return fmt.Errorf("plugin %s missing plugin.json", id)
		}
		manifest, err := plugins.ParseManifest(rawManifest)
		if err != nil {
			return fmt.Errorf("plugin %s invalid manifest: %w", id, err)
		}
		if manifest.ID != id {
			return fmt.Errorf("plugin %s manifest id mismatch: %s", id, manifest.ID)
		}
		archiveName := fmt.Sprintf("%s-%s.zip", manifest.ID, manifest.Version)
		archiveBytes, err := buildDeterministicPluginZip(files)
		if err != nil {
			return fmt.Errorf("zip plugin %s: %w", id, err)
		}
		archivePath := filepath.Join(outDir, archiveName)
		if err := os.WriteFile(archivePath, archiveBytes, 0o644); err != nil {
			return err
		}
		archiveSum := sha256.Sum256(archiveBytes)
		contentDigest := plugins.ContentDigest(files)
		entryMinCore := strings.TrimSpace(manifest.MinCoreVersion)
		if entryMinCore == "" {
			entryMinCore = minCore
		}
		legacyCompat := isLegacyV0214Manifest(rawManifest, manifest)
		if !legacyCompat && (entryMinCore == "" || isAtMostV0214(entryMinCore)) {
			entryMinCore = "0.2.15"
		}
		entry := plugins.OfficialPluginEntry{
			ID:             manifest.ID,
			Name:           manifest.Name,
			Version:        manifest.Version,
			APIVersion:     manifest.APIVersion,
			Description:    manifest.Description,
			HostVersions:   manifest.HostVersions,
			MinCoreVersion: entryMinCore,
			Capabilities:   manifest.CapabilityNames(),
			Archive:        archiveName,
			ArchiveBytes:   int64(len(archiveBytes)),
			ArchiveSHA256:  hex.EncodeToString(archiveSum[:]),
			ContentDigest:  contentDigest,
			PublishedAt:    publishedAt,
			ReleaseNotes:   notes[id],
		}
		if legacyCompat {
			legacyEntries = append(legacyEntries, entry)
		} else {
			extendedEntries = append(extendedEntries, entry)
		}
	}

	catalog := plugins.OfficialPluginCatalog{
		GeneratedAt:     publishedAt,
		Plugins:         legacyEntries,
		ExtendedPlugins: extendedEntries,
	}
	if hostUI != nil {
		if int64(len(hostUI.archiveBytes)) > webassets.MaxHostUIArchiveBytes {
			return fmt.Errorf("host UI archive %s exceeds the zip size limit", hostUI.archiveName)
		}
		if err := os.WriteFile(filepath.Join(outDir, hostUI.archiveName), hostUI.archiveBytes, 0o644); err != nil {
			return err
		}
		catalog.HostUI = &plugins.OfficialHostUIEntry{
			Version:        hostUI.version,
			MinCoreVersion: hostUI.minCore,
			HostVersions:   hostUI.hostVersions,
			Archive:        hostUI.archiveName,
			ArchiveBytes:   int64(len(hostUI.archiveBytes)),
			ArchiveSHA256:  hostUI.archiveSHA256,
			ContentDigest:  hostUI.contentDigest,
			PublishedAt:    hostUI.publishedAt,
			ReleaseNotes:   hostUI.releaseNotes,
		}
	}
	signedBytes, err := plugins.SignPluginCatalog(catalog, keyID, privKey)
	if err != nil {
		return err
	}
	manifestPath := filepath.Join(outDir, plugins.PluginManifestAssetName)
	return os.WriteFile(manifestPath, signedBytes, 0o644)
}

func buildDeterministicPluginZip(files map[string][]byte) ([]byte, error) {
	names := make([]string, 0, len(files))
	for name := range files {
		names = append(names, name)
	}
	sort.Strings(names)
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	fixedTime := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	for _, name := range names {
		header := &zip.FileHeader{
			Name:     name,
			Method:   zip.Deflate,
			Modified: fixedTime,
		}
		header.SetMode(0o644)
		w, err := zw.CreateHeader(header)
		if err != nil {
			return nil, err
		}
		if _, err := w.Write(files[name]); err != nil {
			return nil, err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func runVerify(args []string) error {
	fs := flag.NewFlagSet("verify", flag.ContinueOnError)
	dir := fs.String("dir", "dist/plugins-release", "Directory containing plugins-manifest.json and plugin zip archives")
	if err := fs.Parse(args); err != nil {
		return err
	}
	keys := bundledPlugins.OfficialPublicKeys()
	if err := verifyReleaseDir(*dir, keys); err != nil {
		return err
	}
	fmt.Printf("Verified signed plugin release in %s\n", *dir)
	return nil
}

func runVerifyManifest(args []string) error {
	fs := flag.NewFlagSet("verify-manifest", flag.ContinueOnError)
	manifestPath := fs.String("manifest", "", "Path to signed plugins-manifest.json")
	printHostUIArchive := fs.Bool("print-host-ui-archive", false, "Print verified hostUi archive filename (or empty line if absent)")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*manifestPath) == "" {
		return errors.New("--manifest is required")
	}
	raw, err := os.ReadFile(strings.TrimSpace(*manifestPath))
	if err != nil {
		return fmt.Errorf("read manifest: %w", err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, bundledPlugins.OfficialPublicKeys())
	if err != nil {
		return err
	}
	if *printHostUIArchive {
		if catalog.HostUI != nil {
			fmt.Println(catalog.HostUI.Archive)
		}
		return nil
	}
	fmt.Printf("Verified signed manifest %s (%d plugins)\n", *manifestPath, len(catalog.AllPlugins()))
	return nil
}

func verifyReleaseDir(dir string, keys map[string]ed25519.PublicKey) error {
	raw, err := os.ReadFile(filepath.Join(dir, plugins.PluginManifestAssetName))
	if err != nil {
		return fmt.Errorf("read %s: %w", plugins.PluginManifestAssetName, err)
	}
	catalog, err := plugins.VerifySignedPluginManifest(raw, keys)
	if err != nil {
		return err
	}
	if len(catalog.AllPlugins()) == 0 {
		return errors.New("signed catalog contains no plugins")
	}
	for _, entry := range catalog.AllPlugins() {
		unpacked, err := verifyCatalogArchive(dir, entry.Archive, entry.ArchiveBytes, entry.ArchiveSHA256, entry.ContentDigest)
		if err != nil {
			return err
		}
		manifest, err := plugins.ParseManifest(unpacked["plugin.json"])
		if err != nil {
			return fmt.Errorf("archive %s invalid plugin.json: %w", entry.Archive, err)
		}
		if manifest.ID != entry.ID || manifest.Version != entry.Version {
			return fmt.Errorf("archive %s manifest metadata mismatch", entry.Archive)
		}
	}
	if catalog.HostUI != nil {
		_, err := verifiedHostUIArchive(dir, catalog.HostUI)
		return err
	}
	return nil
}

func isAtMostV0214(version string) bool {
	cmp, valid := webassets.CompareCoreSemver(version, "0.2.14")
	return valid && cmp <= 0
}

func verifyCatalogArchive(dir, archive string, archiveBytes int64, archiveSHA256, contentDigest string) (map[string][]byte, error) {
	archivePath := filepath.Join(dir, archive)
	data, err := pluginpackage.ReadArchiveFile(archivePath)
	if err != nil {
		return nil, fmt.Errorf("missing archive %s: %w", archive, err)
	}
	if int64(len(data)) != archiveBytes {
		return nil, fmt.Errorf("archive %s byte size mismatch: got %d want %d", archive, len(data), archiveBytes)
	}
	sum := sha256.Sum256(data)
	if hex.EncodeToString(sum[:]) != archiveSHA256 {
		return nil, fmt.Errorf("archive %s sha256 mismatch", archive)
	}
	unpacked, err := unpackZipBytes(data)
	if err != nil {
		return nil, fmt.Errorf("open zip %s: %w", archive, err)
	}
	if actual := plugins.ContentDigest(unpacked); actual != contentDigest {
		return nil, fmt.Errorf("archive %s contentDigest mismatch: got %s want %s", archive, actual, contentDigest)
	}
	return unpacked, nil
}

func unpackZipBytes(data []byte) (map[string][]byte, error) {
	return pluginpackage.UnpackZip(data)
}

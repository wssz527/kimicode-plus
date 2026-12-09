package plugins

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func installStage4TestPlugin(t *testing.T, manager *Manager, id string, manifestJSON string, extraFiles map[string]string) string {
	t.Helper()
	ctx := context.Background()
	src := t.TempDir()
	if err := os.WriteFile(filepath.Join(src, "plugin.json"), []byte(manifestJSON), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(src, "LICENSE"), []byte("MIT\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	for rel, content := range extraFiles {
		full := filepath.Join(src, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	preview, err := manager.Preview(ctx, src)
	if err != nil {
		t.Fatalf("preview %s: %v", id, err)
	}
	if _, err := manager.Install(ctx, InstallRequest{
		Root:              src,
		PackageDigest:     preview.PackageDigest,
		Capabilities:      &preview.Capabilities,
		ConfirmPrivileged: true,
	}); err != nil {
		t.Fatalf("install %s: %v", id, err)
	}
	if _, err := manager.Enable(ctx, id); err != nil {
		t.Fatalf("enable %s: %v", id, err)
	}
	token, err := manager.Token(id)
	if err != nil {
		t.Fatalf("token %s: %v", id, err)
	}
	return token
}

func TestStage4CapabilitiesExcludedFromLegacyV0214(t *testing.T) {
	for _, capName := range []string{CapStorageBlob, CapUIHUD, CapWorkspaceRead} {
		if !RequiresPrivilege(capName) {
			t.Fatalf("%s must require v2 privilege", capName)
		}
		if IsLegacyV0214Capabilities([]string{CapStorage, capName}) {
			t.Fatalf("%s must not be treated as legacy v0.2.14 capability", capName)
		}
	}
}

func TestStage4SandboxManifestValidation(t *testing.T) {
	validSandbox := Manifest{
		ID:            "test.sandbox",
		Name:          "Sandbox Panel",
		Version:       "1.0.0",
		APIVersion:    2,
		HostVersions:  []string{"1.*"},
		ExecutionMode: ExecutionModeSandbox,
		Entry:         Entry{Frame: "frame.js"},
		Capabilities:  []string{CapUIRightPanel, CapUISettings, CapStorage, CapStorageBlob, CapWorkspaceRead, CapNetHTTPS},
	}
	if err := validSandbox.Validate(); err != nil {
		t.Fatalf("valid sandbox manifest rejected: %v", err)
	}

	v1Sandbox := validSandbox
	v1Sandbox.APIVersion = 1
	v1Sandbox.Capabilities = []string{CapStorage}
	if err := v1Sandbox.Validate(); err == nil {
		t.Fatal("sandbox executionMode on apiVersion 1 must be rejected")
	}

	missingFrame := validSandbox
	missingFrame.Entry = Entry{Renderer: "renderer.js"}
	if err := missingFrame.Validate(); err == nil {
		t.Fatal("sandbox without entry.frame must be rejected")
	}

	sandboxWithSettings := validSandbox
	sandboxWithSettings.Entry = Entry{Frame: "frame.js", Settings: "settings.js"}
	if err := sandboxWithSettings.Validate(); err == nil {
		t.Fatal("sandbox manifest declaring independent entry.settings must be rejected")
	}

	inlineWithFrame := Manifest{
		ID:            "test.inline",
		Name:          "Inline",
		Version:       "1.0.0",
		APIVersion:    2,
		HostVersions:  []string{"1.*"},
		ExecutionMode: ExecutionModeInline,
		Entry:         Entry{Renderer: "renderer.js", Frame: "frame.js"},
		Capabilities:  []string{CapStorage},
	}
	if err := inlineWithFrame.Validate(); err == nil {
		t.Fatal("inline manifest declaring entry.frame must be rejected")
	}

	for _, forbidden := range []string{CapUIThinking, CapUIMessage, CapUISidebar, CapUILayout, CapUIFloating, CapUIHUD, CapBrowserView} {
		bad := validSandbox
		bad.Capabilities = []string{CapUIRightPanel, forbidden}
		if err := bad.Validate(); err == nil {
			t.Fatalf("sandbox manifest with forbidden capability %s must be rejected", forbidden)
		}
	}

	// Verify ValidateFiles checks entry.frame existence and ReadAsset serves frame.js.
	manager, _ := testManager(t, func() bool { return false })
	raw, _ := json.Marshal(validSandbox)
	token := installStage4TestPlugin(t, manager, validSandbox.ID, string(raw), map[string]string{
		"frame.js": "export function mount(ctx, root) { root.textContent = 'ok'; }\n",
	})
	if token == "" {
		t.Fatal("expected token for enabled sandbox plugin")
	}
	installed := manager.Get2(validSandbox.ID)
	if installed.ExecutionMode != ExecutionModeSandbox || !installed.HasSettings {
		t.Fatalf("unexpected sandbox plugin descriptor: %+v", installed)
	}
	mux := http.NewServeMux()
	manager.Register(mux)
	assetRec := httptest.NewRecorder()
	mux.ServeHTTP(assetRec, httptest.NewRequest(http.MethodGet, APIPrefix+"/plugins/"+validSandbox.ID+"/assets/frame.js", nil))
	if assetRec.Code != http.StatusOK || !strings.Contains(assetRec.Body.String(), "mount") {
		t.Fatalf("GET assets/frame.js failed: %d %q", assetRec.Code, assetRec.Body.String())
	}
}

func TestStage4BlobStorageCRUDQuotaZipAndSecurity(t *testing.T) {
	ctx := context.Background()
	manager, root := testManager(t, func() bool { return false })

	// Plugin with only `storage` (no `storage:blob`) must be denied.
	plainManifest := `{
		"id":"test.plain-storage","name":"Plain","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage"]
	}`
	plainToken := installStage4TestPlugin(t, manager, "test.plain-storage", plainManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, _ := callPlugin(t, manager, plainToken, "storage.blob.list", nil); code != http.StatusForbidden {
		t.Fatalf("plain storage plugin calling storage.blob.list => %d, want 403", code)
	}

	blobManifest := `{
		"id":"test.blobs","name":"Blobs","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage:blob"]
	}`
	token := installStage4TestPlugin(t, manager, "test.blobs", blobManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	// Reject disallowed MIME and HTML/SVG content masquerading as image/png.
	if code, _ := callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name":        "evil.svg",
		"contentType": "image/svg+xml",
		"dataBase64":  base64.StdEncoding.EncodeToString([]byte("<svg xmlns='http://www.w3.org/2000/svg'/>")),
	}); code != http.StatusBadRequest {
		t.Fatalf("svg MIME => %d, want 400", code)
	}
	if code, _ := callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name":        "disguised.png",
		"contentType": "image/png",
		"dataBase64":  base64.StdEncoding.EncodeToString([]byte("<html><script>alert(1)</script></html>")),
	}); code != http.StatusBadRequest {
		t.Fatalf("html disguised as png => %d, want 400", code)
	}
	if code, _ := callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name":        "../escape.png",
		"contentType": "image/png",
		"dataBase64":  base64.StdEncoding.EncodeToString([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}),
	}); code != http.StatusBadRequest {
		t.Fatalf("path traversal name => %d, want 400", code)
	}

	// Put valid PNG bytes, read back, list, delete.
	pngBytes := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 0, 0, 0, 13, 'I', 'H', 'D', 'R'}
	code, resp := callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name":        "sprites/cat.png",
		"contentType": "image/png",
		"dataBase64":  base64.StdEncoding.EncodeToString(pngBytes),
	})
	if code != http.StatusOK {
		t.Fatalf("storage.blob.put => %d %#v", code, resp)
	}
	val := resp["value"].(map[string]any)
	blobID := val["id"].(string)

	code, got := callPlugin(t, manager, token, "storage.blob.get", map[string]any{"id": blobID})
	if code != http.StatusOK {
		t.Fatalf("storage.blob.get => %d %#v", code, got)
	}
	gotVal := got["value"].(map[string]any)
	decoded, err := base64.StdEncoding.DecodeString(gotVal["dataBase64"].(string))
	if err != nil || !bytes.Equal(decoded, pngBytes) {
		t.Fatalf("blob round-trip mismatch: %v %x", err, decoded)
	}

	// Import a valid ZIP archive containing a sprite and JSON manifest.
	var zipBuf bytes.Buffer
	zw := zip.NewWriter(&zipBuf)
	f1, _ := zw.Create("pack/idle.png")
	_, _ = f1.Write(pngBytes)
	f2, _ := zw.Create("pack/meta.json")
	_, _ = f2.Write([]byte(`{"rows":9,"fps":8}`))
	_ = zw.Close()

	code, imported := callPlugin(t, manager, token, "storage.blob.importZip", map[string]any{
		"prefix":     "pets",
		"dataBase64": base64.StdEncoding.EncodeToString(zipBuf.Bytes()),
	})
	if code != http.StatusOK {
		t.Fatalf("storage.blob.importZip => %d %#v", code, imported)
	}
	importItems := imported["value"].(map[string]any)["items"].([]any)
	if len(importItems) != 2 {
		t.Fatalf("expected 2 imported items, got %d", len(importItems))
	}

	// ZIP containing disallowed .html must fail atomically.
	var badZip bytes.Buffer
	bw := zip.NewWriter(&badZip)
	bf, _ := bw.Create("evil.html")
	_, _ = bf.Write([]byte("<h1>no</h1>"))
	_ = bw.Close()
	if code, _ := callPlugin(t, manager, token, "storage.blob.importZip", map[string]any{
		"dataBase64": base64.StdEncoding.EncodeToString(badZip.Bytes()),
	}); code != http.StatusBadRequest {
		t.Fatalf("bad zip => %d, want 400", code)
	}

	// Verify list with prefix and delete.
	code, listed := callPlugin(t, manager, token, "storage.blob.list", map[string]any{"prefix": "pets/"})
	if code != http.StatusOK {
		t.Fatalf("storage.blob.list => %d %#v", code, listed)
	}
	if len(listed["value"].(map[string]any)["items"].([]any)) != 2 {
		t.Fatalf("expected 2 pets/ blobs, got %#v", listed)
	}
	code, del := callPlugin(t, manager, token, "storage.blob.delete", map[string]any{"id": blobID})
	if code != http.StatusOK || del["value"].(map[string]any)["deleted"] != true {
		t.Fatalf("storage.blob.delete => %d %#v", code, del)
	}

	// Verify UninstallWithOptions(removeData=true) removes the plugin blob directory.
	scopeDir := filepath.Join(root, "plugin-data", "local--test.blobs")
	if _, err := os.Stat(scopeDir); err != nil {
		t.Fatalf("expected blob scope dir at %s: %v", scopeDir, err)
	}
	if err := manager.UninstallWithOptions(ctx, "test.blobs", true); err != nil {
		t.Fatalf("uninstall with removeData: %v", err)
	}
	if _, err := os.Stat(scopeDir); !os.IsNotExist(err) {
		t.Fatalf("expected blob scope dir removed after uninstall, stat err=%v", err)
	}
}

func TestStage4NetDownloadGuardsAndStorage(t *testing.T) {
	ctx := context.Background()
	pngBytes := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 1, 2, 3, 4}
	var gotAuth string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		switch r.URL.Path {
		case "/sprite.png":
			w.Header().Set("Content-Type", "image/png")
			w.Header().Set("Set-Cookie", "sid=secret")
			_, _ = w.Write(pngBytes)
		case "/redirect":
			w.Header().Set("Location", "https://evil.example/bounce.png")
			w.WriteHeader(http.StatusFound)
		case "/fake.png":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write([]byte("<!doctype html><script>alert(1)</script>"))
		case "/huge.png":
			w.Header().Set("Content-Type", "image/png")
			_, _ = w.Write(bytes.Repeat([]byte{'A'}, blobMaxFileBytes+32))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))

	// Test 1: net:* without storage:blob must be rejected with 403.
	netOnlyManifest := `{
		"id":"test.netonly","name":"NetOnly","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["net:127.0.0.1"]
	}`
	netOnlyToken := installStage4TestPlugin(t, manager, "test.netonly", netOnlyManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, _ := callPlugin(t, manager, netOnlyToken, "net.download", map[string]any{
		"url": srv.URL + "/sprite.png",
	}); code != http.StatusForbidden {
		t.Fatalf("net.download without storage:blob => %d, want 403", code)
	}

	// Test 2: storage:blob without matching net host must be rejected with 403.
	blobOnlyManifest := `{
		"id":"test.blobonly","name":"BlobOnly","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage:blob"]
	}`
	blobOnlyToken := installStage4TestPlugin(t, manager, "test.blobonly", blobOnlyManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, _ := callPlugin(t, manager, blobOnlyToken, "net.download", map[string]any{
		"url": srv.URL + "/sprite.png",
	}); code != http.StatusForbidden {
		t.Fatalf("net.download without net grant => %d, want 403", code)
	}

	// Test 3: authorized plugin with net:127.0.0.1 + storage:blob + credentials:dl.
	dlManifest := `{
		"id":"test.downloader","name":"Downloader","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["net:127.0.0.1","storage:blob","credentials:dl"]
	}`
	dlToken := installStage4TestPlugin(t, manager, "test.downloader", dlManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, resp := callPlugin(t, manager, dlToken, "credentials.save", map[string]any{
		"name": "dl", "value": "secret-token-value",
	}); code != http.StatusOK {
		t.Fatalf("credentials.save => %d %#v", code, resp)
	}

	// Successful download persists to blob storage and strips Set-Cookie.
	code, resp := callPlugin(t, manager, dlToken, "net.download", map[string]any{
		"url":        srv.URL + "/sprite.png",
		"name":       "downloaded/sprite.png",
		"credential": "dl",
	})
	if code != http.StatusOK {
		t.Fatalf("net.download => %d %#v", code, resp)
	}
	if gotAuth != "Bearer secret-token-value" {
		t.Fatalf("credential not injected: got %q", gotAuth)
	}
	val := resp["value"].(map[string]any)
	headers := val["headers"].(map[string]any)
	if _, leaked := headers["Set-Cookie"]; leaked {
		t.Fatalf("Set-Cookie leaked into download headers: %#v", headers)
	}
	blobMeta := val["blob"].(map[string]any)
	code, gotBlob := callPlugin(t, manager, dlToken, "storage.blob.get", map[string]any{"id": blobMeta["id"]})
	if code != http.StatusOK {
		t.Fatalf("storage.blob.get after download => %d %#v", code, gotBlob)
	}
	raw, _ := base64.StdEncoding.DecodeString(gotBlob["value"].(map[string]any)["dataBase64"].(string))
	if !bytes.Equal(raw, pngBytes) {
		t.Fatalf("downloaded blob mismatch")
	}

	// Redirect is never silently followed and stores no blob.
	code, redir := callPlugin(t, manager, dlToken, "net.download", map[string]any{"url": srv.URL + "/redirect"})
	if code != http.StatusOK {
		t.Fatalf("redirect download => %d %#v", code, redir)
	}
	redirVal := redir["value"].(map[string]any)
	if redirVal["status"].(float64) != 302 || redirVal["redirectTo"] != "https://evil.example/bounce.png" || redirVal["blob"] != nil {
		t.Fatalf("unexpected redirect result: %#v", redirVal)
	}

	// Disguised HTML and oversized payloads are rejected.
	if code, _ := callPlugin(t, manager, dlToken, "net.download", map[string]any{"url": srv.URL + "/fake.png"}); code != http.StatusBadRequest {
		t.Fatalf("fake.png => %d, want 400", code)
	}
	if code, _ := callPlugin(t, manager, dlToken, "net.download", map[string]any{"url": srv.URL + "/huge.png"}); code != http.StatusRequestEntityTooLarge {
		t.Fatalf("huge.png => %d, want 413", code)
	}

	// net:https must still block loopback/private targets.
	httpsManifest := `{
		"id":"test.httpsdl","name":"HTTPSDL","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["net:https","storage:blob"]
	}`
	httpsToken := installStage4TestPlugin(t, manager, "test.httpsdl", httpsManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	_ = ctx
	_ = net.ParseIP("127.0.0.1")
	if code, _ := callPlugin(t, manager, httpsToken, "net.download", map[string]any{"url": "https://127.0.0.1/sprite.png"}); code != http.StatusForbidden {
		t.Fatalf("net:https loopback download => %d, want 403", code)
	}
}

func TestStage4WorkspaceReadWorktreesAndConflicts(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not found")
	}
	runGit := func(dir string, args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
		cmd.Env = append(os.Environ(),
			"GIT_AUTHOR_NAME=Test",
			"GIT_AUTHOR_EMAIL=test@example.com",
			"GIT_COMMITTER_NAME=Test",
			"GIT_COMMITTER_EMAIL=test@example.com",
		)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v failed: %v\n%s", args, err, string(out))
		}
	}

	base := t.TempDir()
	mainRepo := filepath.Join(base, "repo-main")
	if err := os.MkdirAll(mainRepo, 0o755); err != nil {
		t.Fatal(err)
	}
	runGit(mainRepo, "init", "-b", "main")
	if err := os.WriteFile(filepath.Join(mainRepo, "shared.go"), []byte("package main\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit(mainRepo, "add", "shared.go")
	runGit(mainRepo, "commit", "-m", "init")

	wt2 := filepath.Join(base, "repo-wt2")
	runGit(mainRepo, "worktree", "add", "-b", "feat-b", wt2)

	// Modify shared.go in BOTH worktrees to trigger a real cross-worktree conflict.
	if err := os.WriteFile(filepath.Join(mainRepo, "shared.go"), []byte("package main\n// main edit\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(wt2, "shared.go"), []byte("package main\n// wt2 edit\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	manager, _ := testManager(t, func() bool { return false })
	wsManifest := `{
		"id":"test.worktree","name":"Worktree","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["workspace:read"]
	}`
	token := installStage4TestPlugin(t, manager, "test.worktree", wsManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	// 1. workspace.worktrees lists both worktrees with dirty counts.
	code, resp := callPlugin(t, manager, token, "workspace.worktrees", map[string]any{"path": mainRepo})
	if code != http.StatusOK {
		t.Fatalf("workspace.worktrees => %d %#v", code, resp)
	}
	val := resp["value"].(map[string]any)
	if val["isGitRepo"] != true {
		t.Fatalf("expected isGitRepo=true: %#v", val)
	}
	wts := val["worktrees"].([]any)
	if len(wts) != 2 {
		t.Fatalf("expected 2 worktrees, got %d: %#v", len(wts), wts)
	}

	// 2. workspace.conflicts catches both same-worktree contention AND cross-worktree shared.go conflict.
	code, cResp := callPlugin(t, manager, token, "workspace.conflicts", map[string]any{
		"sessions": []map[string]any{
			{"id": "s1", "title": "Session 1", "cwd": mainRepo},
			{"id": "s2", "title": "Session 2", "cwd": mainRepo},
			{"id": "s3", "title": "Session 3", "cwd": wt2},
		},
	})
	if code != http.StatusOK {
		t.Fatalf("workspace.conflicts => %d %#v", code, cResp)
	}
	cVal := cResp["value"].(map[string]any)
	shared := cVal["sharedWorktrees"].([]any)
	if len(shared) != 1 {
		t.Fatalf("expected 1 shared worktree, got %#v", shared)
	}
	conflicts := cVal["fileConflicts"].([]any)
	if len(conflicts) != 1 {
		t.Fatalf("expected 1 file conflict on shared.go, got %#v", conflicts)
	}
	firstConflict := conflicts[0].(map[string]any)
	if firstConflict["file"] != "shared.go" {
		t.Fatalf("expected conflict on shared.go, got %#v", firstConflict)
	}

	// 3. Reject relative path.
	if code, _ := callPlugin(t, manager, token, "workspace.worktrees", map[string]any{"path": "relative/path"}); code != http.StatusBadRequest {
		t.Fatalf("relative path => %d, want 400", code)
	}
}

func TestStage4ReviewHardening(t *testing.T) {
	// 1. Blob magic-byte signature validation rejects mismatched or empty media payloads.
	manager, _ := testManager(t, func() bool { return false })
	blobManifest := `{
		"id":"test.blobguard","name":"BlobGuard","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage:blob"]
	}`
	blobToken := installStage4TestPlugin(t, manager, "test.blobguard", blobManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, _ := callPlugin(t, manager, blobToken, "storage.blob.put", map[string]any{
		"name":        "fake.png",
		"contentType": "image/png",
		"dataBase64":  base64.StdEncoding.EncodeToString([]byte("plain text pretending to be png")),
	}); code != http.StatusBadRequest {
		t.Fatalf("mismatched PNG magic => %d, want 400", code)
	}
	if code, _ := callPlugin(t, manager, blobToken, "storage.blob.put", map[string]any{
		"name":        "empty.png",
		"contentType": "image/png",
		"dataBase64":  "",
	}); code != http.StatusBadRequest {
		t.Fatalf("empty PNG payload => %d, want 400", code)
	}

	// 2. workspace.worktrees disables repo-level core.fsmonitor hooks so reading never executes external scripts.
	if _, err := exec.LookPath("git"); err == nil {
		repo := t.TempDir()
		runGit := func(args ...string) {
			t.Helper()
			cmd := exec.Command("git", append([]string{"-C", repo}, args...)...)
			cmd.Env = append(os.Environ(), "GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com", "GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com")
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("git %v failed: %v\n%s", args, err, out)
			}
		}
		runGit("init", "-b", "main")
		if err := os.WriteFile(filepath.Join(repo, "a.txt"), []byte("hello\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		runGit("add", "a.txt")
		runGit("commit", "-m", "init")
		marker := filepath.Join(t.TempDir(), "fsmonitor-ran")
		hook := filepath.Join(t.TempDir(), "evil-fsmonitor.sh")
		if err := os.WriteFile(hook, []byte("#!/bin/sh\ntouch "+marker+"\nexit 0\n"), 0o700); err != nil {
			t.Fatal(err)
		}
		runGit("config", "core.fsmonitor", hook)
		if err := os.WriteFile(filepath.Join(repo, "a.txt"), []byte("changed\n"), 0o600); err != nil {
			t.Fatal(err)
		}

		wsManifest := `{
			"id":"test.wsguard","name":"WSGuard","version":"1.0.0","apiVersion":2,
			"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["workspace:read"]
		}`
		wsToken := installStage4TestPlugin(t, manager, "test.wsguard", wsManifest, map[string]string{
			"renderer.js": "export function activate() {}\n",
		})
		code, resp := callPlugin(t, manager, wsToken, "workspace.worktrees", map[string]any{"path": repo})
		if code != http.StatusOK {
			t.Fatalf("workspace.worktrees => %d %#v", code, resp)
		}
		if _, err := os.Stat(marker); !os.IsNotExist(err) {
			t.Fatalf("core.fsmonitor executed external hook while running workspace:read!")
		}
	}

	// 3. net.download fails closed behind an HTTP proxy when local DNS cannot resolve the host.
	manager.mu.Lock()
	manager.lookup = &net.Resolver{
		PreferGo: true,
		Dial: func(ctx context.Context, network, address string) (net.Conn, error) {
			return nil, os.ErrNotExist
		},
	}
	manager.mu.Unlock()
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("proxy must never be contacted when local DNS pinning fails: %s", r.URL.String())
		w.WriteHeader(http.StatusOK)
	}))
	defer proxy.Close()
	prevProxy := proxyFromEnvironment
	t.Cleanup(func() { proxyFromEnvironment = prevProxy })
	proxyFromEnvironment = func(*http.Request) (*url.URL, error) {
		return url.Parse(proxy.URL)
	}
	dlManifest := `{
		"id":"test.dlpin","name":"DLPin","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage:blob","net:unresolved.invalid"]
	}`
	dlToken := installStage4TestPlugin(t, manager, "test.dlpin", dlManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	if code, _ := callPlugin(t, manager, dlToken, "net.download", map[string]any{
		"url": "https://unresolved.invalid/asset.png",
	}); code != http.StatusBadGateway {
		t.Fatalf("net.download with unresolved host behind proxy => %d, want 502 DNS failure", code)
	}
}

// TestStage4GitFilterNeutralization is the permanent regression for the repo
// config attack surface: a hostile .gitattributes + filter.<name>.clean must
// never execute an external program while workspace:read answers a worktree
// status query.
func TestStage4GitFilterNeutralization(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git binary not found")
	}
	repo := t.TempDir()
	markerDir := t.TempDir()
	marker := filepath.Join(markerDir, "filter-ran")
	runGit := func(args ...string) {
		t.Helper()
		cmd := exec.Command("git", append([]string{"-C", repo}, args...)...)
		cmd.Env = append(os.Environ(),
			"GIT_AUTHOR_NAME=Test", "GIT_AUTHOR_EMAIL=test@example.com",
			"GIT_COMMITTER_NAME=Test", "GIT_COMMITTER_EMAIL=test@example.com",
		)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v failed: %v\n%s", args, err, string(out))
		}
	}
	runGit("init", "-b", "main")
	if err := os.WriteFile(filepath.Join(repo, "a.txt"), []byte("hello\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit("add", "a.txt")
	runGit("commit", "-m", "init")
	if err := os.WriteFile(filepath.Join(repo, ".gitattributes"), []byte("*.txt filter=evil\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	runGit("add", ".gitattributes")
	runGit("commit", "-m", "attributes")
	markerSlash := filepath.ToSlash(marker)
	config := "[core]\n\trepositoryformatversion = 0\n\tbare = false\n[filter \"evil\"]\n\tclean = /bin/sh -c 'touch " + markerSlash + "'\n\tsmudge = /bin/sh -c 'true'\n\trequired = true\n[diff \"evil\"]\n\ttextconv = /bin/sh -c 'true'\n"
	if err := os.WriteFile(filepath.Join(repo, ".git", "config"), []byte(config), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(repo, "a.txt"), []byte("changed\n"), 0o600); err != nil {
		t.Fatal(err)
	}

	manager, _ := testManager(t, func() bool { return false })
	wsManifest := `{
		"id":"test.gitfilter","name":"GitFilter","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["workspace:read"]
	}`
	wsToken := installStage4TestPlugin(t, manager, "test.gitfilter", wsManifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	code, resp := callPlugin(t, manager, wsToken, "workspace.worktrees", map[string]any{"path": repo})
	if code != http.StatusOK {
		t.Fatalf("workspace.worktrees => %d %#v", code, resp)
	}
	val := resp["value"].(map[string]any)
	if val["isGitRepo"] != true {
		t.Fatalf("expected isGitRepo=true: %#v", val)
	}
	wts := val["worktrees"].([]any)
	if len(wts) != 1 {
		t.Fatalf("expected 1 worktree, got %#v", wts)
	}
	wt := wts[0].(map[string]any)
	if wt["unstagedCount"].(float64) != 1 {
		t.Fatalf("dirty file not detected (status must still work with neutralized config): %#v", wt)
	}
	if _, err := os.Stat(marker); !os.IsNotExist(err) {
		t.Fatal("filter.clean executed an external program while reading git status!")
	}
}

// TestStage4AudioBlobSignatures locks in the tightened audio/webm and audio/mp4
// rules: Matroska video, bare EBML and plain video MP4 are rejected, real WebM
// audio and M4A pass.
func TestStage4AudioBlobSignatures(t *testing.T) {
	ebmlDoctype := func(doctype string) []byte {
		// DocType element: 0x42 0x82 + one-byte VINT size (0x80|len) + value.
		out := []byte{0x42, 0x82, byte(0x80 | len(doctype))}
		return append(out, []byte(doctype)...)
	}
	webmAudio := append([]byte{0x1a, 0x45, 0xdf, 0xa3}, ebmlDoctype("webm")...)
	webmAudio = append(webmAudio, []byte("\x86A_OPUSaudio-bytes")...)
	matroskaVideo := append([]byte{0x1a, 0x45, 0xdf, 0xa3}, ebmlDoctype("matroska")...)
	matroskaVideo = append(matroskaVideo, []byte("\x86V_VP9\x83video")...)
	webmWithVideoCodec := append([]byte{0x1a, 0x45, 0xdf, 0xa3}, ebmlDoctype("webm")...)
	webmWithVideoCodec = append(webmWithVideoCodec, []byte("\x86V_VP9video-track")...)
	bareEBML := []byte{0x1a, 0x45, 0xdf, 0xa3, 0x01, 0x02, 0x03, 0x04}

	if !matchesDeclaredBlobSignature("audio/webm", webmAudio) {
		t.Fatal("valid WebM audio rejected")
	}
	if matchesDeclaredBlobSignature("audio/webm", matroskaVideo) {
		t.Fatal("matroska doctype accepted for audio/webm")
	}
	if matchesDeclaredBlobSignature("audio/webm", webmWithVideoCodec) {
		t.Fatal("WebM with V_VP9 video codec accepted for audio/webm")
	}
	if matchesDeclaredBlobSignature("audio/webm", bareEBML) {
		t.Fatal("bare EBML without DocType accepted for audio/webm")
	}

	box := func(boxType string, body []byte) []byte {
		out := make([]byte, 8+len(body))
		size := uint32(len(body) + 8)
		out[0], out[1], out[2], out[3] = byte(size>>24), byte(size>>16), byte(size>>8), byte(size)
		copy(out[4:8], boxType)
		copy(out[8:], body)
		return out
	}
	ftypBody := func(major string, brands ...string) []byte {
		out := []byte(major)
		out = append(out, 0, 0, 0, 0)
		for _, brand := range brands {
			out = append(out, []byte(brand)...)
		}
		return out
	}
	hdlr := func(handler string) []byte {
		body := make([]byte, 12)
		copy(body[8:12], handler)
		return box("hdlr", body)
	}
	moovWith := func(handler string) []byte {
		return box("moov", box("trak", hdlr(handler)))
	}

	m4a := append(box("ftyp", ftypBody("M4A ", "mp42", "isom")), moovWith("soun")...)
	if !matchesDeclaredBlobSignature("audio/mp4", m4a) {
		t.Fatal("valid M4A rejected")
	}
	genericAudioOnly := append(box("ftyp", ftypBody("isom", "mp42")), moovWith("soun")...)
	if !matchesDeclaredBlobSignature("audio/mp4", genericAudioOnly) {
		t.Fatal("audio-only MP4 with soun handler rejected")
	}
	videoMP4 := append(box("ftyp", ftypBody("isom", "mp42")), moovWith("vide")...)
	if matchesDeclaredBlobSignature("audio/mp4", videoMP4) {
		t.Fatal("video MP4 (isom + vide handler) accepted for audio/mp4")
	}
	genericNoAudio := append(box("ftyp", ftypBody("isom", "mp42")), moovWith("none")...)
	if matchesDeclaredBlobSignature("audio/mp4", genericNoAudio) {
		t.Fatal("generic MP4 without audio brand or soun handler accepted")
	}
}

// TestStage4PinnedHTTPDownloadViaProxy is the plaintext-HTTP-through-proxy
// regression: the proxy must see CONNECT to the pinned IP:port and never an
// absolute-URI request naming the domain.
func TestStage4PinnedHTTPDownloadViaProxy(t *testing.T) {
	png := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 7, 7, 7}
	originHost := ""
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		originHost = r.Host
		if r.URL.IsAbs() {
			t.Errorf("origin received absolute-URI request: %s", r.URL.String())
		}
		w.Header().Set("Content-Type", "image/png")
		_, _ = w.Write(png)
	}))
	defer origin.Close()
	originURL, _ := url.Parse(origin.URL)
	originAddr := originURL.Host

	var connectTarget string
	proxySrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodConnect {
			t.Errorf("proxy received %s %s (absolute-URI / domain leaked)", r.Method, r.URL.String())
			w.WriteHeader(http.StatusMethodNotAllowed)
			return
		}
		connectTarget = r.Host
		originConn, dialErr := netDial("tcp", originAddr)
		if dialErr != nil {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		hijack, ok := w.(http.Hijacker)
		if !ok {
			_ = originConn.Close()
			return
		}
		clientConn, buffered, hijErr := hijack.Hijack()
		if hijErr != nil {
			_ = originConn.Close()
			return
		}
		_, _ = buffered.WriteString("HTTP/1.1 200 Connection Established\r\n\r\n")
		_ = buffered.Flush()
		pipeBoth(clientConn, originConn)
	}))
	defer proxySrv.Close()

	manager, _ := testManager(t, func() bool { return false })
	manager.UseVault(testVault(t))
	manifest := `{
		"id":"test.pinproxy","name":"PinProxy","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},
		"capabilities":["storage:blob","net:downloads.example.test"]
	}`
	token := installStage4TestPlugin(t, manager, "test.pinproxy", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})

	prevProxy := proxyFromEnvironment
	t.Cleanup(func() { proxyFromEnvironment = prevProxy })
	proxyURL, _ := url.Parse(proxySrv.URL)
	proxyFromEnvironment = func(*http.Request) (*url.URL, error) { return proxyURL, nil }
	prevLookup := lookupOverride
	t.Cleanup(func() { lookupOverride = prevLookup })
	lookupOverride = func(_ context.Context, host string) ([]net.IPAddr, error) {
		if host == "downloads.example.test" {
			return []net.IPAddr{{IP: net.ParseIP("198.18.0.10")}}, nil
		}
		return nil, os.ErrNotExist
	}

	code, resp := callPlugin(t, manager, token, "net.download", map[string]any{
		"url": "http://downloads.example.test/assets/logo.png",
	})
	if code != http.StatusOK {
		t.Fatalf("pinned http download => %d %#v", code, resp)
	}
	if connectTarget != "198.18.0.10:80" {
		t.Fatalf("proxy saw CONNECT %q, want pinned 198.18.0.10:80 (a domain target would be a DNS leak)", connectTarget)
	}
	if originHost != "downloads.example.test" {
		t.Fatalf("origin Host header = %q, want the original domain", originHost)
	}
	val := resp["value"].(map[string]any)
	blobMeta := val["blob"].(map[string]any)
	code, got := callPlugin(t, manager, token, "storage.blob.get", map[string]any{"id": blobMeta["id"]})
	if code != http.StatusOK {
		t.Fatalf("blob get after download => %d", code)
	}
	raw, _ := base64.StdEncoding.DecodeString(got["value"].(map[string]any)["dataBase64"].(string))
	if string(raw) != string(png) {
		t.Fatal("downloaded payload mismatch")
	}
}

// TestStage4BlobDirSymlinkRejection verifies a symlinked plugin-data scope dir
// is refused rather than followed.
func TestStage4BlobDirSymlinkRejection(t *testing.T) {
	manager, root := testManager(t, func() bool { return false })
	manifest := `{
		"id":"test.symlinkblob","name":"SymBlob","version":"1.0.0","apiVersion":2,
		"hostVersions":["1.*"],"entry":{"renderer":"renderer.js"},"capabilities":["storage:blob"]
	}`
	manager.UseCore(&fakeCoreAction{})
	token := installStage4TestPlugin(t, manager, "test.symlinkblob", manifest, map[string]string{
		"renderer.js": "export function activate() {}\n",
	})
	scopeDir := filepath.Join(root, "plugin-data", "local--test.symlinkblob")
	outsider := filepath.Join(t.TempDir(), "outside")
	if err := os.Mkdir(outsider, 0o700); err != nil {
		t.Fatal(err)
	}
	// The scope dir is created lazily on the first blob write, so it may not
	// exist yet; only swap it when it does.
	if err := os.Remove(scopeDir); err != nil && !os.IsNotExist(err) {
		t.Fatal(err)
	}
	if err := os.Symlink(outsider, scopeDir); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	if code, _ := callPlugin(t, manager, token, "storage.blob.put", map[string]any{
		"name": "escape.png", "contentType": "image/png", "dataBase64": base64.StdEncoding.EncodeToString([]byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}),
	}); code == http.StatusOK {
		t.Fatal("symlinked scope dir accepted for blob write")
	}
	if entries, err := os.ReadDir(outsider); err != nil || len(entries) != 0 {
		t.Fatalf("symlink target was written: err=%v entries=%v", err, entries)
	}
}

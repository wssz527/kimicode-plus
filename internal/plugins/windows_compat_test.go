package plugins

import (
	"bytes"
	"crypto/sha256"
	"net/http"
	"os"
	"path/filepath"
	"reflect"
	"runtime"
	"strings"
	"testing"
	"unicode/utf8"

	"enhancedkimi/internal/platform"
)

func withUTF8BOM(data []byte) []byte {
	out := make([]byte, 0, len(data)+3)
	out = append(out, 0xef, 0xbb, 0xbf)
	return append(out, data...)
}

func TestParseManifestAcceptsLeadingUTF8BOMWithoutMutatingInput(t *testing.T) {
	plain := []byte(manifestFor("test.bom", 2, nil))
	expected, err := ParseManifest(plain)
	if err != nil {
		t.Fatal(err)
	}
	raw := withUTF8BOM(plain)
	before := sha256.Sum256(raw)

	got, err := ParseManifest(raw)
	if err != nil {
		t.Fatalf("manifest with UTF-8 BOM: %v", err)
	}
	if !reflect.DeepEqual(got, expected) {
		t.Fatalf("BOM changed parsed manifest: got %+v, want %+v", got, expected)
	}
	if after := sha256.Sum256(raw); after != before || !bytes.HasPrefix(raw, utf8BOM) {
		t.Fatal("ParseManifest mutated the caller's original bytes")
	}
}

func TestParseManifestWithBOMKeepsStrictValidation(t *testing.T) {
	plain := manifestFor("test.bom", 2, nil)
	unknown := strings.Replace(plain, `"apiVersion"`, `"apiVerison"`, 1)
	cases := map[string][]byte{
		"bom only":         {0xef, 0xbb, 0xbf},
		"unknown field":    withUTF8BOM([]byte(unknown)),
		"trailing content": withUTF8BOM([]byte(plain + `{}`)),
	}
	for name, raw := range cases {
		if _, err := ParseManifest(raw); err == nil {
			t.Errorf("%s: ParseManifest unexpectedly accepted invalid manifest", name)
		}
	}
}

func TestManifestRejectsWindowsReservedDeviceIDs(t *testing.T) {
	reserved := []string{"con.plugin", "prn.plugin", "aux.plugin", "nul.plugin", "com1.plugin", "lpt9.plugin"}
	for _, id := range reserved {
		if !platform.WindowsDeviceName(id) {
			t.Errorf("reserved device ID %q was not identified", id)
		}
		if _, err := ParseManifest([]byte(manifestFor(id, 2, nil))); runtime.GOOS == "windows" {
			if err == nil {
				t.Errorf("reserved device ID %q was accepted on Windows", id)
			}
		} else if err != nil {
			t.Errorf("reserved device ID %q broke a non-Windows manifest: %v", id, err)
		}
	}
	for _, id := range []string{"console.plugin", "plugin.con", "com0.plugin", "com10.plugin", "con-helper.plugin"} {
		if _, err := ParseManifest([]byte(manifestFor(id, 2, nil))); err != nil {
			t.Errorf("non-reserved ID %q was rejected: %v", id, err)
		}
	}
}

func TestSafeAttachmentNameKeepsWindowsSafeUTF8(t *testing.T) {
	inputs := []string{
		strings.Repeat("中", 40) + ".txt",
		strings.Repeat("中文附件", 32) + ".txt",
		strings.Repeat("😀", 40) + ".png",
	}
	for _, input := range inputs {
		got := safeAttachmentName(input)
		if got == "" || len(got) > 120 || !utf8.ValidString(got) {
			t.Errorf("safeAttachmentName(%q) = %q, len=%d valid=%v", input, got, len(got), utf8.ValidString(got))
			continue
		}
		if filepath.Ext(got) == "" {
			t.Errorf("safeAttachmentName(%q) lost its extension: %q", input, got)
		}
		if strings.HasSuffix(got, ".") || strings.HasSuffix(got, " ") {
			t.Errorf("safeAttachmentName(%q) has a Windows-trailing character: %q", input, got)
		}
	}
}

func TestSafeAttachmentNameRemovesWindowsIllegalCharactersAndReservedNames(t *testing.T) {
	if got := safeAttachmentName(`a<b>c:d"e|f?g*h.txt`); got != "abcdefgh.txt" {
		t.Fatalf("illegal characters were not removed: %q", got)
	}
	if got := safeAttachmentName(`<>:"\|?*`); got != "" {
		t.Fatalf("all-illegal name = %q, want empty", got)
	}
	if got := safeAttachmentName("  report.txt... "); got != "report.txt" {
		t.Fatalf("trailing dots/spaces = %q, want report.txt", got)
	}
	reserved := map[string]string{
		"CON":         "_CON",
		"con.txt":     "_con.txt",
		"NUL.tar.gz":  "_NUL.tar.gz",
		"COM1.log":    "_COM1.log",
		"LPT9":        "_LPT9",
		"console.txt": "console.txt",
		"COM10.log":   "COM10.log",
		"plugin.CON":  "plugin.CON",
	}
	for input, want := range reserved {
		if got := safeAttachmentName(input); got != want {
			t.Errorf("safeAttachmentName(%q) = %q, want %q", input, got, want)
		}
	}
}

func TestStagedChineseAndWindowsUnsafeNamesSurviveSend(t *testing.T) {
	manager, token := officialManager(t, &pluginCoreDouble{}, []string{CapAttachments})
	longName := strings.Repeat("中文附件", 32) + ".txt"
	code, value := callPlugin(t, manager, token, "attachments.stage", map[string]any{
		"files": []any{
			map[string]any{"name": longName, "data": base64Of("中文内容")},
			map[string]any{"name": `报告:一|二?.txt`, "data": base64Of("second")},
		},
	})
	if code != http.StatusOK {
		t.Fatalf("attachments.stage => %d %#v", code, value)
	}
	files, _ := stagedFiles(t, value)
	if len(files) != 2 {
		t.Fatalf("staged %d files, want 2", len(files))
	}
	paths := make([]string, 0, len(files))
	for _, item := range files {
		path := item["path"].(string)
		if !utf8.ValidString(path) {
			t.Fatalf("staged path is not valid UTF-8: %q", path)
		}
		if strings.ContainsAny(filepath.Base(path), `<>:"/\|?*`) {
			t.Fatalf("staged path contains a Windows-illegal character: %q", path)
		}
		if _, err := os.Stat(path); err != nil {
			t.Fatalf("staged file is not readable: %v", err)
		}
		paths = append(paths, path)
	}
	if code, sent := callPlugin(t, manager, token, "attachments.send", map[string]any{
		"id": "s1", "text": "see attached", "paths": paths,
	}); code != http.StatusOK {
		t.Fatalf("attachments.send after UTF-8-safe staging => %d %#v", code, sent)
	}
}

package platform

import (
	"go/ast"
	"go/build"
	"go/parser"
	"go/token"
	"io/fs"
	"path/filepath"
	"strings"
	"testing"
)

// A new plugin action can bring console flashes back even if the shared
// launcher itself passes its native tests. Check the Windows production files
// on every CI host, including platform-neutral code compiled for Windows.
func TestWindowsCommandLaunchSites(t *testing.T) {
	target := build.Default
	target.GOOS, target.GOARCH, target.CgoEnabled = "windows", "amd64", false
	// These launches manage their own process flags or cannot run on Windows.
	exceptions := map[string]bool{
		"platform/command_windows.go:BackgroundCommand":           true,
		"extbridge/trust_windows.go:certutilCommand":              true,
		"desktop/cdp_platform_windows.go:windowsSpawnInspectable": true,
		"updater/process_windows.go:cleanupSupervisor":            true,
		"updater/supervisor.go:startSupervisor":                   true,
		"updater/supervisor.go:startCore":                         true,
		"desktop/accounts.go:detectRunningKimiCLIWithOptions":     true,
		"desktop/cdp.go:darwinPS":                                 true,
		"desktop/cdp.go:inspectorPortOwner":                       true,
		"desktop/launch_agent.go:loaded":                          true,
		"desktop/launch_agent.go:bootstrap":                       true,
		"desktop/launch_agent.go:bootout":                         true,
		"desktop/launch_agent.go:loadedLaunchProgram":             true,
		"kctmigration/service.go:realSystem":                      true,
	}
	for _, root := range []string{"..", filepath.Join("..", "..", "cmd")} {
		err := filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if entry.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
				return nil
			}
			if ok, err := target.MatchFile(filepath.Dir(path), entry.Name()); err != nil || !ok {
				return err
			}
			files := token.NewFileSet()
			file, err := parser.ParseFile(files, path, nil, parser.ImportsOnly)
			if err != nil {
				return err
			}
			name := ""
			for _, imp := range file.Imports {
				if imp.Path.Value == `"os/exec"` {
					name = "exec"
					if imp.Name != nil {
						name = imp.Name.Name
					}
				}
			}
			if name == "" {
				return nil
			}
			file, err = parser.ParseFile(files, path, nil, parser.SkipObjectResolution)
			if err != nil {
				return err
			}
			rel, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			for _, decl := range file.Decls {
				fn, ok := decl.(*ast.FuncDecl)
				if !ok || exceptions[filepath.ToSlash(rel)+":"+fn.Name.Name] {
					continue
				}
				ast.Inspect(fn, func(n ast.Node) bool {
					s, ok := n.(*ast.SelectorExpr)
					if !ok || s.Sel.Name != "Command" && s.Sel.Name != "CommandContext" {
						return true
					}
					if id, ok := s.X.(*ast.Ident); ok && id.Name == name {
						t.Errorf("%s: use platform.BackgroundCommand for Windows background work", files.Position(s.Pos()))
					}
					return true
				})
			}
			return nil
		})
		if err != nil {
			t.Fatal(err)
		}
	}
}

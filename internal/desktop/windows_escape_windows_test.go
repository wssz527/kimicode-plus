//go:build windows

package desktop

import (
	"strings"
	"syscall"
	"testing"
)

// TestWindowsEscapeArgumentMatchesSyscall 在真实 Windows 上对照 portable 转义与
// syscall.EscapeArg 的逐字节一致性（含中文、%VAR%、逗号、末尾反斜杠）。
// 本文件只在 Windows 编译并执行；macOS 侧不做任何原生运行时断言。
func TestWindowsEscapeArgumentMatchesSyscall(t *testing.T) {
	cases := []string{
		`D:\Data\`,
		`D:\Dir with space\`,
		`a"b`,
		`a\"b`,
		`a b`,
		``,
		`plain`,
		`D:\工具\数据\`,
		`D:\数据,%TEMP%\`,
		`D:\Home\"quoted"`,
		strings.Repeat(`\`, 5),
	}
	for _, arg := range cases {
		if got, want := windowsEscapeArgumentPortable(arg), syscall.EscapeArg(arg); got != want {
			t.Errorf("portable escape %q = %q, syscall.EscapeArg = %q", arg, got, want)
		}
	}
}

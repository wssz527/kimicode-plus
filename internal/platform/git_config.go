package platform

import (
	"bytes"
	"context"
	"errors"
	"strings"
)

// Bound the output of config probes without buffering arbitrary config values.
type gitConfigOutput struct{ buf bytes.Buffer }

func (b *gitConfigOutput) Write(p []byte) (int, error) {
	if b.buf.Len()+len(p) > 64<<10 {
		return 0, errors.New("Git 配置输出超过上限")
	}
	return b.buf.Write(p)
}

// GitLineEndingArgs reads only the effective line ending settings. Windows
// installations frequently supply autocrlf in the system config, which is
// deliberately unavailable to status/diff. Never copy unvalidated config.
func GitLineEndingArgs(ctx context.Context, binary, dir string) []string {
	cmd := GitReadCommand(ctx, binary, "-C", dir, "config", "--null", "--get-regexp", `^core\.(autocrlf|eol)$`)
	cmd.Env = GitEnvironment()
	var out gitConfigOutput
	cmd.Stdout = &out
	if RunGit(cmd) != nil {
		return nil
	}
	// Git uses the last occurrence of each key. Keep the command line bounded
	// even if a config file is included several times.
	var autoCRLF, eol string
	for entry := range strings.SplitSeq(out.buf.String(), "\x00") {
		key, value, hasValue := strings.Cut(entry, "\n")
		value = strings.ToLower(value)
		switch key {
		case "core.autocrlf":
			if !hasValue {
				value = "true"
			}
			switch value {
			case "true", "1", "yes", "on":
				autoCRLF = "true"
			case "false", "0", "no", "off", "":
				autoCRLF = "false"
			case "input":
				autoCRLF = "input"
			default:
				autoCRLF = ""
			}
		case "core.eol":
			switch value {
			case "lf", "crlf", "native":
				eol = value
			default:
				eol = ""
			}
		}
	}
	var args []string
	if autoCRLF != "" {
		args = append(args, "-c", "core.autocrlf="+autoCRLF)
	}
	if eol != "" {
		args = append(args, "-c", "core.eol="+eol)
	}
	return args
}

// GitWorktreeReadArgs checks local and included config under exactly the
// environment used for the read. A filter can run even on status and on a
// diff with --no-ext-diff and --no-textconv. Refuse such reads before Git
// touches worktree contents. The plugin shadow index has its own isolation.
func GitWorktreeReadArgs(ctx context.Context, binary, dir string) ([]string, error) {
	cmd := GitReadCommand(ctx, binary, "-C", dir, "config", "--null", "--name-only", "--list")
	var keys gitConfigOutput
	cmd.Stdout = &keys
	if err := RunGit(cmd); err != nil {
		return nil, errors.New("无法确认工作区的 Git 配置")
	}
	for key := range strings.SplitSeq(keys.buf.String(), "\x00") {
		key = strings.ToLower(key)
		if key == "core.worktree" || strings.HasPrefix(key, "filter.") && (strings.HasSuffix(key, ".clean") || strings.HasSuffix(key, ".process")) {
			return nil, errors.New("工作区设置了自定义工作树或可执行 Git 过滤器，请手动核对 Git 状态")
		}
	}
	return GitLineEndingArgs(ctx, binary, dir), nil
}

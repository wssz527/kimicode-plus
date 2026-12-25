package platform

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"
)

// ParsedLaunchdPlist captures the ownership-relevant top-level fields of a
// macOS LaunchAgent plist.
type ParsedLaunchdPlist struct {
	Label            string
	Program          string
	ProgramArguments []string
	WorkingDirectory string
	Digest           string
}

// ParseLaunchdPlist parses the top-level <dict> of a LaunchAgent XML plist
// using encoding/xml so comments, nested dicts, whitespace and key ordering
// cannot confuse ownership verification.
func ParseLaunchdPlist(data []byte) (ParsedLaunchdPlist, error) {
	var parsed ParsedLaunchdPlist
	sum := sha256.Sum256(data)
	parsed.Digest = hex.EncodeToString(sum[:])

	dec := xml.NewDecoder(bytes.NewReader(data))
	inTopDict := false
	dictDepth := 0
	var currentKey string
	for {
		tok, err := dec.Token()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return ParsedLaunchdPlist{}, err
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "dict":
				dictDepth++
				if dictDepth == 1 {
					inTopDict = true
				}
			case "key":
				if inTopDict && dictDepth == 1 {
					var key string
					if err := dec.DecodeElement(&key, &t); err != nil {
						return ParsedLaunchdPlist{}, err
					}
					currentKey = strings.TrimSpace(key)
				}
			case "string":
				if inTopDict && dictDepth == 1 && currentKey != "" {
					var val string
					if err := dec.DecodeElement(&val, &t); err != nil {
						return ParsedLaunchdPlist{}, err
					}
					switch currentKey {
					case "Label":
						parsed.Label = val
					case "Program":
						parsed.Program = val
					case "WorkingDirectory":
						parsed.WorkingDirectory = val
					}
					currentKey = ""
				}
			case "array":
				if inTopDict && dictDepth == 1 && currentKey == "ProgramArguments" {
					var arr struct {
						Items []string `xml:"string"`
					}
					if err := dec.DecodeElement(&arr, &t); err != nil {
						return ParsedLaunchdPlist{}, err
					}
					parsed.ProgramArguments = arr.Items
					currentKey = ""
				} else if inTopDict && dictDepth == 1 {
					if err := dec.Skip(); err != nil {
						return ParsedLaunchdPlist{}, err
					}
					currentKey = ""
				}
			default:
				if inTopDict && dictDepth == 1 && currentKey != "" {
					if err := dec.Skip(); err != nil {
						return ParsedLaunchdPlist{}, err
					}
					currentKey = ""
				}
			}
		case xml.EndElement:
			if t.Name.Local == "dict" && dictDepth > 0 {
				dictDepth--
				if dictDepth == 0 {
					inTopDict = false
				}
			}
		}
	}
	return parsed, nil
}

// SamePathCleanOrSymlink compares two filesystem paths after cleaning and
// resolving symlinks when both targets exist.
func SamePathCleanOrSymlink(left, right string) bool {
	left = strings.TrimSpace(left)
	right = strings.TrimSpace(right)
	if left == "" || right == "" {
		return false
	}
	if filepath.Clean(left) == filepath.Clean(right) {
		return true
	}
	rl, errL := filepath.EvalSymlinks(left)
	rr, errR := filepath.EvalSymlinks(right)
	return errL == nil && errR == nil && filepath.Clean(rl) == filepath.Clean(rr)
}

// ExtractDataDirArg parses --data-dir / -data-dir arguments (both separate
// token and =value forms) and rejects missing or conflicting values.
func ExtractDataDirArg(args []string) (string, bool) {
	found := ""
	for i := 0; i < len(args); i++ {
		arg := args[i]
		var val string
		switch {
		case arg == "--data-dir" || arg == "-data-dir":
			if i+1 >= len(args) {
				return "", false
			}
			val = args[i+1]
			i++
		case strings.HasPrefix(arg, "--data-dir="):
			val = strings.TrimPrefix(arg, "--data-dir=")
		case strings.HasPrefix(arg, "-data-dir="):
			val = strings.TrimPrefix(arg, "-data-dir=")
		default:
			continue
		}
		val = strings.TrimSpace(val)
		if val == "" {
			return "", false
		}
		if found != "" && !SamePathCleanOrSymlink(found, val) {
			return "", false
		}
		found = val
	}
	return found, found != ""
}

func verifyCoreArgs(args []string, dataDir string) error {
	hasResident := false
	for _, a := range args {
		if a == "--resident" || a == "-resident" {
			hasResident = true
		}
	}
	if !hasResident || (len(args) > 0 && args[0] == "attach") {
		return errors.New("启动参数不是常驻核心（缺少 --resident 或属于 attach 子命令）")
	}
	argDataDir, ok := ExtractDataDirArg(args)
	if !ok {
		return errors.New("启动参数缺少 --data-dir")
	}
	if !SamePathCleanOrSymlink(argDataDir, dataDir) {
		return fmt.Errorf("启动参数 --data-dir（%s）与当前数据目录（%s）不匹配", argDataDir, dataDir)
	}
	return nil
}

// VerifyLaunchdCorePlist strictly verifies that plistPath describes the managed
// resident core belonging to (expectedLabel, dataDir, targetExe).
func VerifyLaunchdCorePlist(plistPath, expectedLabel, dataDir, targetExe string) (ParsedLaunchdPlist, error) {
	if plistPath == "" || expectedLabel == "" || dataDir == "" || targetExe == "" {
		return ParsedLaunchdPlist{}, errors.New("登录项归属校验参数不完整")
	}
	if !filepath.IsAbs(dataDir) || !filepath.IsAbs(targetExe) {
		return ParsedLaunchdPlist{}, errors.New("数据目录或可执行文件路径必须是绝对路径")
	}
	data, err := os.ReadFile(plistPath)
	if err != nil {
		return ParsedLaunchdPlist{}, fmt.Errorf("无法读取登录项 plist：%w", err)
	}
	parsed, err := ParseLaunchdPlist(data)
	if err != nil {
		return ParsedLaunchdPlist{}, fmt.Errorf("无法解析登录项 plist：%w", err)
	}
	if parsed.Label != expectedLabel {
		return ParsedLaunchdPlist{}, fmt.Errorf("登录项 Label（%s）与预期（%s）不匹配", parsed.Label, expectedLabel)
	}
	hasProg := strings.TrimSpace(parsed.Program) != ""
	hasProgArgs := len(parsed.ProgramArguments) > 0 && strings.TrimSpace(parsed.ProgramArguments[0]) != ""
	if !hasProg && !hasProgArgs {
		return ParsedLaunchdPlist{}, errors.New("登录项 plist 缺少可执行文件路径")
	}
	if hasProg && hasProgArgs && !SamePathCleanOrSymlink(parsed.Program, parsed.ProgramArguments[0]) {
		return ParsedLaunchdPlist{}, fmt.Errorf("登录项 plist 的 Program（%s）与 ProgramArguments[0]（%s）冲突", parsed.Program, parsed.ProgramArguments[0])
	}
	exe := parsed.Program
	var args []string
	if hasProgArgs {
		exe = parsed.ProgramArguments[0]
		args = parsed.ProgramArguments[1:]
	}
	if !SamePathCleanOrSymlink(exe, targetExe) {
		return ParsedLaunchdPlist{}, fmt.Errorf("登录项可执行文件（%s）与目标（%s）不匹配", exe, targetExe)
	}
	if err := verifyCoreArgs(args, dataDir); err != nil {
		return ParsedLaunchdPlist{}, err
	}
	if strings.TrimSpace(parsed.WorkingDirectory) != "" && !SamePathCleanOrSymlink(parsed.WorkingDirectory, dataDir) {
		return ParsedLaunchdPlist{}, fmt.Errorf("登录项 WorkingDirectory（%s）与数据目录（%s）冲突", parsed.WorkingDirectory, dataDir)
	}
	return parsed, nil
}

// ParsedLaunchctlPrint captures top-level fields from `launchctl print`.
type ParsedLaunchctlPrint struct {
	PID          int
	Program      string
	Arguments    []string
	HasArguments bool
	State        string
}

// ParseLaunchctlPrint parses real `launchctl print gui/<uid>/<label>` output
// while tracking brace nesting so nested blocks (such as subdomain,
// environment, endpoints, or properties) cannot spoof top-level pid/program.
func ParseLaunchctlPrint(output string) ParsedLaunchctlPrint {
	var parsed ParsedLaunchctlPrint
	lines := strings.Split(output, "\n")

	// Detect whether output is wrapped in an outer `gui/<uid>/<label> = { ... }`
	// service block (top-level keys sit at brace depth 1) or flat key=value lines
	// (top-level keys sit at brace depth 0).
	topDepth := 0
	for _, raw := range lines {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		if strings.HasSuffix(trimmed, "{") {
			topDepth = 1
		}
		break
	}

	depth := 0
	inArguments := false
	argsDepth := -1

	for _, raw := range lines {
		trimmed := strings.TrimSpace(raw)
		if trimmed == "" {
			continue
		}
		if trimmed == "}" || strings.HasPrefix(trimmed, "}") {
			if inArguments && depth == argsDepth {
				inArguments = false
				argsDepth = -1
			}
			if depth > 0 {
				depth--
			}
			continue
		}
		if inArguments && depth == argsDepth {
			// Preserve spaces inside paths (e.g. "Application Support").
			// launchctl prints each argument indented with tabs/spaces.
			arg := strings.Trim(raw, " \t\r")
			if arg != "" {
				parsed.Arguments = append(parsed.Arguments, arg)
			}
			continue
		}

		opensBlock := strings.HasSuffix(trimmed, "{")
		if depth == topDepth {
			switch {
			case trimmed == "arguments = {" || strings.HasPrefix(trimmed, "arguments = {"):
				parsed.HasArguments = true
				inArguments = true
				argsDepth = depth + 1
			case strings.HasPrefix(trimmed, "pid = "):
				if pid, err := strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(trimmed, "pid = "))); err == nil && pid > 0 {
					parsed.PID = pid
				}
			case strings.HasPrefix(trimmed, "program = "):
				parsed.Program = strings.TrimSpace(strings.TrimPrefix(trimmed, "program = "))
			case strings.HasPrefix(trimmed, "state = "):
				parsed.State = strings.TrimSpace(strings.TrimPrefix(trimmed, "state = "))
			}
		}
		if opensBlock {
			depth++
		}
	}
	return parsed
}

// VerifyLoadedLaunchdCore strictly verifies that a live loaded launchd service
// parsed from `launchctl print` belongs to (dataDir, targetExe). Missing
// program or arguments are rejected (fail-closed) rather than accepted.
func VerifyLoadedLaunchdCore(printed ParsedLaunchctlPrint, dataDir, targetExe string) error {
	if strings.TrimSpace(printed.Program) == "" {
		return errors.New("launchd 已加载服务缺少 program 字段，无法确认归属")
	}
	if !SamePathCleanOrSymlink(printed.Program, targetExe) {
		return fmt.Errorf("launchd 已加载服务的 program（%s）与目标（%s）不匹配", printed.Program, targetExe)
	}
	if !printed.HasArguments || len(printed.Arguments) == 0 {
		return errors.New("launchd 已加载服务缺少 arguments 字段，无法确认数据目录归属")
	}
	if !SamePathCleanOrSymlink(printed.Arguments[0], targetExe) {
		return fmt.Errorf("launchd 已加载服务的 arguments[0]（%s）与目标（%s）不匹配", printed.Arguments[0], targetExe)
	}
	return verifyCoreArgs(printed.Arguments[1:], dataDir)
}

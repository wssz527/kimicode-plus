package plugins

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"

	"enhancedkimi/internal/platform"
	"enhancedkimi/internal/webassets"
)

// APIVersion is the newest plugin API the host implements. Version 1 manifests
// keep their exact meaning; version 2 adds the privileged capabilities listed in
// capability.go. A manifest that asks for anything else is refused instead of
// guessed at.
const APIVersion = 2

// ManifestLimit bounds plugin.json. A manifest is a declaration, not data.
const ManifestLimit = 64 << 10

var (
	idPattern           = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,31}\.[a-z0-9][a-z0-9-]{0,31}$`)
	versionPattern      = regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`)
	hostPattern         = regexp.MustCompile(`^[0-9]+(\.[0-9]+){0,2}$|^[0-9]+(\.[0-9]+){0,1}\.\*$`)
	upstreamRepoPattern = regexp.MustCompile(`^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`)
	entryPattern        = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$`)
	commandIDPattern    = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9._-]{0,63}$`)
	contributionIDExpr  = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$`)
	settingsKeyExpr     = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9._-]{0,63}$`)
	utf8BOM             = []byte{0xef, 0xbb, 0xbf}
)

var knownUISlots = map[string]bool{
	"sidebar":          true,
	"settings":         true,
	"thinking":         true,
	"message":          true,
	"entry":            true,
	"sidebar-nav":      true,
	"main-area":        true,
	"right-panel":      true,
	"layout":           true,
	"floating":         true,
	"settings-slot":    true,
	"composer-toolbar": true,
	"provider-form":    true,
	"hud":              true,
}

var knownEntrySlots = map[string]bool{
	"entry":       true,
	"sidebar-nav": true,
	"main-area":   true,
	"right-panel": true,
}

func isKnownUISlot(name string) bool {
	return knownUISlots[name]
}

func isKnownEntrySlot(name string) bool {
	return knownEntrySlots[name]
}

// ExecutionMode controls whether a plugin's UI runs inline inside the host
// renderer or isolated inside a strict sandbox iframe communicated with over
// MessageChannel.
const (
	ExecutionModeInline  = "inline"
	ExecutionModeSandbox = "sandbox"
)

var sandboxForbiddenCapabilities = map[string]bool{
	CapUIThinking:        true,
	CapUIMessage:         true,
	CapUISidebar:         true,
	CapUILayout:          true,
	CapUIComposerToolbar: true,
	CapUIProviderForm:    true,
	CapUIFloating:        true,
	CapUISettingsSlot:    true,
	CapUIHUD:             true,
	CapBrowserView:       true,
}

// Entry names the ES modules the host loads. All paths are relative to the
// plugin root and must stay inside it.
type Entry struct {
	Renderer string `json:"renderer,omitempty"`
	Settings string `json:"settings,omitempty"`
	Frame    string `json:"frame,omitempty"`
}

// HasActiveEntry reports whether the plugin declares a runtime module (inline
// renderer or sandbox frame) that reports activation readiness.
func (e Entry) HasActiveEntry() bool {
	return e.Renderer != "" || e.Frame != ""
}

// Upstream records where a ported plugin came from, so the plugin page and the
// license collector can attribute it.
type Upstream struct {
	Repo    string `json:"repo,omitempty"`
	Commit  string `json:"commit,omitempty"`
	License string `json:"license,omitempty"`
}

type PluginUpstream struct {
	UpstreamRepo    string `json:"upstreamRepo,omitempty"`
	UpstreamURL     string `json:"upstreamUrl,omitempty"`
	UpstreamCommit  string `json:"upstreamCommit,omitempty"`
	UpstreamLicense string `json:"upstreamLicense,omitempty"`
}

func (m Manifest) upstreamMetadata() PluginUpstream {
	if m.Upstream == nil {
		return PluginUpstream{}
	}
	return PluginUpstream{
		UpstreamRepo: m.Upstream.Repo, UpstreamURL: normalizeUpstreamURL(m.Upstream.Repo),
		UpstreamCommit: m.Upstream.Commit, UpstreamLicense: m.Upstream.License,
	}
}

func normalizeUpstreamURL(repo string) string {
	if upstreamRepoPattern.MatchString(repo) {
		owner, name, _ := strings.Cut(repo, "/")
		if owner != "." && owner != ".." && name != "." && name != ".." {
			return "https://github.com/" + repo
		}
		return ""
	}
	u, err := url.Parse(repo)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil || u.Hostname() == "" {
		return ""
	}
	u.Host = strings.ToLower(u.Host)
	return u.String()
}

// ManifestCommand is one declarative command contribution. The renderer can
// surface it without activating the plugin, so an unactivated plugin still
// appears in the command palette.
type ManifestCommand struct {
	ID    string `json:"id"`
	Title string `json:"title"`
}

// ManifestEntry is one declarative UI mount point. Slots mirror the ui:* slot
// capabilities the manifest must also declare; the contribution only says where
// the plugin wants to appear, the grant still decides whether it may.
type ManifestEntry struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Slot  string `json:"slot"`
	Icon  string `json:"icon,omitempty"`
}

// ManifestSettingsOption represents one select option, accepting either a plain
// string ("fast") or an object ({ "value": "fast", "label": "Fast" }) matching
// the TypeScript plugin SDK.
type ManifestSettingsOption struct {
	Value string
	Label string
}

func (o *ManifestSettingsOption) UnmarshalJSON(data []byte) error {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return errors.New("选项不能为空")
	}
	if trimmed[0] == '"' {
		var value string
		if err := json.Unmarshal(trimmed, &value); err != nil {
			return err
		}
		o.Value = value
		o.Label = ""
		return nil
	}
	var obj struct {
		Value string `json:"value"`
		Label string `json:"label"`
	}
	dec := json.NewDecoder(bytes.NewReader(trimmed))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&obj); err != nil {
		return err
	}
	if err := dec.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return errors.New("选项对象包含多余内容")
	}
	o.Value = obj.Value
	o.Label = obj.Label
	return nil
}

func (o ManifestSettingsOption) MarshalJSON() ([]byte, error) {
	if o.Label == "" {
		return json.Marshal(o.Value)
	}
	return json.Marshal(struct {
		Value string `json:"value"`
		Label string `json:"label"`
	}{Value: o.Value, Label: o.Label})
}

// ManifestSettingsField is one declarative settings field rendered by the host
// settings page without activating the plugin.
type ManifestSettingsField struct {
	Key         string                   `json:"key"`
	Type        string                   `json:"type"`
	Title       string                   `json:"title,omitempty"`
	Label       string                   `json:"label,omitempty"`
	Description string                   `json:"description,omitempty"`
	Help        string                   `json:"help,omitempty"`
	Placeholder string                   `json:"placeholder,omitempty"`
	Default     any                      `json:"default,omitempty"`
	Required    bool                     `json:"required,omitempty"`
	Min         *float64                 `json:"min,omitempty"`
	Max         *float64                 `json:"max,omitempty"`
	Step        *float64                 `json:"step,omitempty"`
	Pattern     string                   `json:"pattern,omitempty"`
	Options     []ManifestSettingsOption `json:"options,omitempty"`
}

// ManifestSettingsProperty is one property of a standard JSON Schema object
// field. It mirrors the subset of JSON Schema keywords the host renderer and the
// TypeScript plugin SDK understand, so a declarative schema written with
// `properties`/`required` behaves the same as the plugin-layer `fields` form.
type ManifestSettingsProperty struct {
	Type        string                   `json:"type,omitempty"`
	Title       string                   `json:"title,omitempty"`
	Description string                   `json:"description,omitempty"`
	Help        string                   `json:"help,omitempty"`
	Placeholder string                   `json:"placeholder,omitempty"`
	Default     any                      `json:"default,omitempty"`
	Enum        []any                    `json:"enum,omitempty"`
	Min         *float64                 `json:"minimum,omitempty"`
	Max         *float64                 `json:"maximum,omitempty"`
	Step        *float64                 `json:"multipleOf,omitempty"`
	Pattern     string                   `json:"pattern,omitempty"`
	Format      string                   `json:"format,omitempty"`
	Options     []ManifestSettingsOption `json:"options,omitempty"`
}

// ManifestSettingsSchema groups declarative settings fields. Fields uses the
// plugin-SDK shape; Properties/Required use the standard JSON Schema shape.
// Both are validated with the same safety rules.
type ManifestSettingsSchema struct {
	Title       string                              `json:"title,omitempty"`
	Description string                              `json:"description,omitempty"`
	Type        string                              `json:"type,omitempty"`
	Required    []string                            `json:"required,omitempty"`
	Properties  map[string]ManifestSettingsProperty `json:"properties,omitempty"`
	Fields      []ManifestSettingsField             `json:"fields,omitempty"`
}

// ManifestContributes collects declarative contributions. Everything here is
// metadata the host renders itself; the plugin's own module only activates when
// an activation event or an explicit user action needs it.
type ManifestContributes struct {
	Commands       []ManifestCommand       `json:"commands,omitempty"`
	Entries        []ManifestEntry         `json:"entries,omitempty"`
	SettingsSchema *ManifestSettingsSchema `json:"settingsSchema,omitempty"`
}

// Manifest is plugin.json. Unknown fields are refused by the parser: a typo in
// a capability name must fail loudly rather than silently drop a permission.
type Manifest struct {
	ID           string   `json:"id"`
	Name         string   `json:"name"`
	Version      string   `json:"version"`
	APIVersion   int      `json:"apiVersion"`
	Description  string   `json:"description,omitempty"`
	Author       string   `json:"author,omitempty"`
	License      string   `json:"license,omitempty"`
	Icon         string   `json:"icon,omitempty"`
	HostVersions []string `json:"hostVersions"`
	Entry        Entry    `json:"entry"`
	Capabilities []string `json:"capabilities"`
	// ExecutionMode selects whether the plugin runs inline in the host renderer
	// (default / "inline") or isolated inside a strict sandbox iframe ("sandbox").
	ExecutionMode string `json:"executionMode,omitempty"`
	// MinCoreVersion optionally pins the KimiCode+ core a plugin release needs.
	// The release CLI falls back to its --min-core flag when a plugin leaves it
	// empty, so the four official plugins are not forced onto one version.
	MinCoreVersion string    `json:"minCoreVersion,omitempty"`
	Upstream       *Upstream `json:"upstream,omitempty"`
	// Contributes declares commands, UI entries and settings fields the host can
	// render from the manifest alone, before the plugin module ever activates.
	Contributes *ManifestContributes `json:"contributes,omitempty"`
	// ActivationEvents lists the events that start the plugin module:
	// onStartup, onSettings, onCommand:<id>, onEntry:<id> or onSlot:<name>.
	ActivationEvents []string `json:"activationEvents,omitempty"`
}

// ParseManifest decodes a manifest strictly. Trailing content after the object
// is refused, because a second document cannot be declared and would be read
// differently by another tool.
func ParseManifest(data []byte) (Manifest, error) {
	manifest := Manifest{}
	if len(data) == 0 {
		return manifest, errors.New("plugin.json 为空")
	}
	if len(data) > ManifestLimit {
		return manifest, fmt.Errorf("plugin.json 超过 %d 字节", ManifestLimit)
	}
	decodingData := data
	if bytes.HasPrefix(decodingData, utf8BOM) {
		decodingData = decodingData[len(utf8BOM):]
		if len(decodingData) == 0 {
			return Manifest{}, errors.New("plugin.json 为空")
		}
	}
	// Strip the BOM only from the local decoding view. Package digests and
	// signed payload verification continue to cover the original bytes.
	decoder := json.NewDecoder(bytes.NewReader(decodingData))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&manifest); err != nil {
		return Manifest{}, fmt.Errorf("plugin.json 无法解析：%w", err)
	}
	if err := decoder.Decode(&struct{}{}); !errors.Is(err, io.EOF) {
		return Manifest{}, errors.New("plugin.json 在对象后还有多余内容")
	}
	if err := manifest.Validate(); err != nil {
		return Manifest{}, err
	}
	return manifest, nil
}

// Validate checks every field the host depends on. It never touches the
// filesystem; ValidateFiles does that.
func (m Manifest) Validate() error {
	if !idPattern.MatchString(m.ID) {
		return errors.New("id 必须是“发布者.名称”的小写形式，例如 kimicode-plus.monitor")
	}
	if runtime.GOOS == "windows" && platform.WindowsDeviceName(m.ID) {
		return errors.New("id 不能使用 Windows 保留设备名")
	}
	if strings.TrimSpace(m.Name) == "" || len(m.Name) > 80 {
		return errors.New("name 必须为 1–80 个字符")
	}
	if !versionPattern.MatchString(m.Version) {
		return errors.New("version 必须是 major.minor.patch")
	}
	if m.APIVersion != 1 && m.APIVersion != APIVersion {
		return fmt.Errorf("apiVersion 必须为 1 或 %d，收到 %d", APIVersion, m.APIVersion)
	}
	if len(m.HostVersions) == 0 || len(m.HostVersions) > 32 {
		return errors.New("hostVersions 必须列出 1–32 个宿主版本")
	}
	for _, version := range m.HostVersions {
		if !hostPattern.MatchString(version) {
			return fmt.Errorf("hostVersions 含无效版本 %q", version)
		}
	}
	switch m.ExecutionMode {
	case "", ExecutionModeInline:
		if err := validateEntry(m.Entry.Renderer, true); err != nil {
			return fmt.Errorf("entry.renderer：%w", err)
		}
		if m.Entry.Frame != "" {
			return errors.New("entry.frame 仅允许在 executionMode=\"sandbox\" 时声明")
		}
	case ExecutionModeSandbox:
		if m.APIVersion < 2 {
			return errors.New("executionMode=\"sandbox\" 需要 apiVersion 2")
		}
		if err := validateEntry(m.Entry.Frame, true); err != nil {
			return fmt.Errorf("entry.frame：%w", err)
		}
		if m.Entry.Settings != "" {
			return errors.New("executionMode=\"sandbox\" 不允许声明独立的 entry.settings，请在 entry.frame 中渲染设置页或使用 contributes.settingsSchema")
		}
		if m.Entry.Renderer != "" {
			if err := validateEntry(m.Entry.Renderer, false); err != nil {
				return fmt.Errorf("entry.renderer：%w", err)
			}
		}
	default:
		return fmt.Errorf("executionMode 仅支持 inline 或 sandbox，收到 %q", m.ExecutionMode)
	}
	if m.Entry.Settings != "" {
		if err := validateEntry(m.Entry.Settings, false); err != nil {
			return fmt.Errorf("entry.settings：%w", err)
		}
	}
	grants, err := m.CapabilityGrants()
	if err != nil {
		return err
	}
	if m.ExecutionMode == ExecutionModeSandbox {
		for _, capName := range grants.Names() {
			if sandboxForbiddenCapabilities[capName] {
				return fmt.Errorf("executionMode=\"sandbox\" 不允许声明直接 DOM 能力 %q", capName)
			}
		}
	}
	if m.MinCoreVersion != "" && !webassets.IsValidCoreVersion(strings.TrimSpace(m.MinCoreVersion)) {
		return errors.New("minCoreVersion 必须是 vX.Y.Z 形式")
	}
	if len(m.Description) > 500 {
		return errors.New("description 不超过 500 个字符")
	}
	if m.Icon != "" {
		if len(m.Icon) > 64 {
			return errors.New("icon 不超过 64 个字符")
		}
		if strings.ContainsAny(m.Icon, "<>") || strings.IndexFunc(m.Icon, func(r rune) bool {
			return r < 0x20 || r == 0x7f
		}) >= 0 {
			return errors.New("icon 不能包含控制字符或 <>")
		}
	}
	if m.Upstream != nil {
		if m.Upstream.Repo != "" && (strings.ContainsAny(m.Upstream.Repo, " \t\n") || len(m.Upstream.Repo) > 200) {
			return errors.New("upstream.repo 无效")
		}
		if m.Upstream.Commit != "" && len(m.Upstream.Commit) > 64 {
			return errors.New("upstream.commit 无效")
		}
	}
	if err := m.validateContributes(); err != nil {
		return err
	}
	if err := m.validateActivationEvents(); err != nil {
		return err
	}
	return nil
}

func (m Manifest) validateContributes() error {
	if m.Contributes == nil {
		return nil
	}
	c := m.Contributes
	if len(c.Commands) > 64 {
		return errors.New("contributes.commands 最多 64 项")
	}
	seenCommands := make(map[string]bool, len(c.Commands))
	for _, command := range c.Commands {
		if !commandIDPattern.MatchString(command.ID) {
			return fmt.Errorf("contributes.commands.id %q 无效", command.ID)
		}
		if seenCommands[command.ID] {
			return fmt.Errorf("contributes.commands.id %q 重复", command.ID)
		}
		seenCommands[command.ID] = true
		if strings.TrimSpace(command.Title) == "" || len(command.Title) > 80 {
			return fmt.Errorf("contributes.commands %s 的 title 必须为 1–80 个字符", command.ID)
		}
	}
	if len(c.Entries) > 16 {
		return errors.New("contributes.entries 最多 16 项")
	}
	seenEntries := make(map[string]bool, len(c.Entries))
	for _, entry := range c.Entries {
		if !contributionIDExpr.MatchString(entry.ID) {
			return fmt.Errorf("contributes.entries.id %q 无效", entry.ID)
		}
		if seenEntries[entry.ID] {
			return fmt.Errorf("contributes.entries.id %q 重复", entry.ID)
		}
		seenEntries[entry.ID] = true
		if strings.TrimSpace(entry.Title) == "" || len(entry.Title) > 80 {
			return fmt.Errorf("contributes.entries %s 的 title 必须为 1–80 个字符", entry.ID)
		}
		if entry.Icon != "" {
			if len(entry.Icon) > 64 {
				return fmt.Errorf("contributes.entries %s 的 icon 不超过 64 个字符", entry.ID)
			}
			if strings.ContainsAny(entry.Icon, "<>") || strings.IndexFunc(entry.Icon, func(r rune) bool {
				return r < 0x20 || r == 0x7f
			}) >= 0 {
				return fmt.Errorf("contributes.entries %s 的 icon 不能包含控制字符或 <>", entry.ID)
			}
		}
		if !isKnownEntrySlot(entry.Slot) {
			return fmt.Errorf("contributes.entries %s 的 slot %q 无效，仅支持 entry、sidebar-nav、main-area 或 right-panel", entry.ID, entry.Slot)
		}
	}
	if c.SettingsSchema != nil {
		schema := c.SettingsSchema
		if len(schema.Fields) > 64 {
			return errors.New("contributes.settingsSchema.fields 最多 64 项")
		}
		seenKeys := make(map[string]bool, len(schema.Fields))
		for _, field := range schema.Fields {
			switch field.Type {
			case "string", "number", "boolean", "select", "textarea", "secret":
			default:
				return fmt.Errorf("contributes.settingsSchema 字段类型只允许 string、number、boolean、select、textarea 或 secret，收到 %q", field.Type)
			}
			if field.Type == "select" {
				if len(field.Options) == 0 {
					return fmt.Errorf("contributes.settingsSchema 字段 %s 是 select 类型但缺少 options", field.Key)
				}
				for _, opt := range field.Options {
					if strings.TrimSpace(opt.Value) == "" {
						return fmt.Errorf("contributes.settingsSchema 字段 %s 包含空选项值", field.Key)
					}
				}
			}
			if err := validateSettingsBounds(field.Key, field.Min, field.Max, field.Step, field.Pattern); err != nil {
				return fmt.Errorf("contributes.settingsSchema %w", err)
			}
			if !settingsKeyExpr.MatchString(field.Key) {
				return fmt.Errorf("contributes.settingsSchema 字段键名 %q 无效", field.Key)
			}
			if seenKeys[field.Key] {
				return fmt.Errorf("contributes.settingsSchema 字段键名 %q 重复", field.Key)
			}
			seenKeys[field.Key] = true
		}
		if schema.Type != "" && schema.Type != "object" {
			return fmt.Errorf("contributes.settingsSchema.type 只允许 object，收到 %q", schema.Type)
		}
		if schema.Title != "" && len(schema.Title) > 80 {
			return errors.New("contributes.settingsSchema.title 不超过 80 个字符")
		}
		if schema.Description != "" && len(schema.Description) > 500 {
			return errors.New("contributes.settingsSchema.description 不超过 500 个字符")
		}
		if len(schema.Properties) > 64 {
			return errors.New("contributes.settingsSchema.properties 最多 64 项")
		}
		if len(schema.Properties) > 0 {
			seenProps := make(map[string]bool, len(schema.Properties))
			for name, prop := range schema.Properties {
				if !settingsKeyExpr.MatchString(name) {
					return fmt.Errorf("contributes.settingsSchema.properties 键名 %q 无效", name)
				}
				if seenProps[name] {
					return fmt.Errorf("contributes.settingsSchema.properties 键名 %q 重复", name)
				}
				seenProps[name] = true
				switch prop.Type {
				case "", "string", "number", "integer", "boolean", "select", "textarea", "secret":
				default:
					return fmt.Errorf("contributes.settingsSchema.properties %s 类型只允许 string、number、integer、boolean、select、textarea 或 secret，收到 %q", name, prop.Type)
				}
				if prop.Format != "" && len(prop.Format) > 64 {
					return fmt.Errorf("contributes.settingsSchema.properties %s 的 format 过长", name)
				}
				if prop.Type == "select" && len(prop.Options) == 0 && len(prop.Enum) == 0 {
					return fmt.Errorf("contributes.settingsSchema.properties %s 是 select 类型但缺少 options 或 enum", name)
				}
				if len(prop.Enum) > 64 {
					return fmt.Errorf("contributes.settingsSchema.properties %s 的 enum 最多 64 项", name)
				}
				for _, val := range prop.Enum {
					switch v := val.(type) {
					case string:
						if strings.TrimSpace(v) == "" {
							return fmt.Errorf("contributes.settingsSchema.properties %s 的 enum 包含空字符串", name)
						}
					case float64, bool:
					default:
						return fmt.Errorf("contributes.settingsSchema.properties %s 的 enum 只允许字符串、数字或布尔值", name)
					}
				}
				for _, opt := range prop.Options {
					if strings.TrimSpace(opt.Value) == "" {
						return fmt.Errorf("contributes.settingsSchema.properties %s 包含空选项值", name)
					}
				}
				if err := validateSettingsBounds(name, prop.Min, prop.Max, prop.Step, prop.Pattern); err != nil {
					return fmt.Errorf("contributes.settingsSchema.properties %w", err)
				}
			}
		}
		seenRequired := make(map[string]bool, len(schema.Required))
		for _, name := range schema.Required {
			if _, ok := schema.Properties[name]; !ok {
				return fmt.Errorf("contributes.settingsSchema.required 引用了未声明的属性 %q", name)
			}
			if seenRequired[name] {
				return fmt.Errorf("contributes.settingsSchema.required 属性 %q 重复", name)
			}
			seenRequired[name] = true
		}
	}
	return nil
}

func validateSettingsBounds(name string, min, max, step *float64, pattern string) error {
	if min != nil && max != nil && *min > *max {
		return fmt.Errorf("字段 %s 的 min 不能大于 max", name)
	}
	if step != nil && *step <= 0 {
		return fmt.Errorf("字段 %s 的 step 必须大于 0", name)
	}
	if pattern != "" {
		if _, err := regexp.Compile(pattern); err != nil {
			return fmt.Errorf("字段 %s 的 pattern 正则无效：%w", name, err)
		}
	}
	return nil
}

func (m Manifest) validateActivationEvents() error {
	if len(m.ActivationEvents) > 64 {
		return errors.New("activationEvents 最多 64 项")
	}
	commandIDs := map[string]bool{}
	entryIDs := map[string]bool{}
	if m.Contributes != nil {
		for _, command := range m.Contributes.Commands {
			commandIDs[command.ID] = true
		}
		for _, entry := range m.Contributes.Entries {
			entryIDs[entry.ID] = true
		}
	}
	for _, raw := range m.ActivationEvents {
		event := strings.TrimSpace(raw)
		if event != raw || event == "" {
			return fmt.Errorf("activationEvents %q 不能包含首尾空白或为空", raw)
		}
		switch {
		case event == "onStartup" || event == "onSettings":
		case strings.HasPrefix(event, "onCommand:"):
			id := strings.TrimPrefix(event, "onCommand:")
			if !commandIDs[id] {
				return fmt.Errorf("activationEvents %q 引用了未声明的命令 %s", event, id)
			}
		case strings.HasPrefix(event, "onEntry:"):
			id := strings.TrimPrefix(event, "onEntry:")
			if !entryIDs[id] {
				return fmt.Errorf("activationEvents %q 引用了未声明的入口 %s", event, id)
			}
		case strings.HasPrefix(event, "onSlot:"):
			name := strings.TrimPrefix(event, "onSlot:")
			if !isKnownUISlot(name) {
				return fmt.Errorf("activationEvents %q 的 slot 名无效", event)
			}
		default:
			return fmt.Errorf("activationEvents 只允许 onStartup、onSettings、onCommand:<id>、onEntry:<id> 或 onSlot:<name>，收到 %q", event)
		}
	}
	return nil
}

func validateEntry(value string, required bool) error {
	if value == "" {
		if required {
			return errors.New("缺少入口文件")
		}
		return nil
	}
	if !entryPattern.MatchString(value) {
		return fmt.Errorf("路径 %q 含不允许的字符", value)
	}
	cleaned := path.Clean(value)
	if cleaned != value || strings.HasPrefix(cleaned, "..") || path.IsAbs(cleaned) {
		return fmt.Errorf("路径 %q 必须位于插件目录内", value)
	}
	if !strings.HasSuffix(strings.ToLower(cleaned), ".js") {
		return errors.New("入口必须是 ES module（.js）")
	}
	return nil
}

// ValidateFiles checks the files the manifest promises actually exist inside
// dir, and that the required LICENSE is present.
func (m Manifest) ValidateFiles(dir string) error {
	if _, err := os.Stat(filepath.Join(dir, "LICENSE")); err != nil {
		return errors.New("缺少 LICENSE 文件")
	}
	for _, name := range []string{m.Entry.Renderer, m.Entry.Settings, m.Entry.Frame} {
		if name == "" {
			continue
		}
		info, err := os.Stat(filepath.Join(dir, filepath.FromSlash(name)))
		if err != nil {
			return fmt.Errorf("缺少入口文件 %s", name)
		}
		if !info.Mode().IsRegular() {
			return fmt.Errorf("入口 %s 不是普通文件", name)
		}
		if info.Size() > 4<<20 {
			return fmt.Errorf("入口 %s 超过 4MB", name)
		}
	}
	return nil
}

// HostVersionSupported reports whether a concrete host version satisfies any
// hostVersions entry. A trailing ".*" is a dot-boundary prefix, so "1.*" covers
// every 1.x.y and "1.3.*" covers 1.3.y but not 1.4.0.
func (m Manifest) HostVersionSupported(host string) bool {
	host = strings.TrimSpace(host)
	if host == "" {
		return false
	}
	for _, allowed := range m.HostVersions {
		allowed = strings.TrimSpace(allowed)
		if allowed == host {
			return true
		}
		if !strings.HasSuffix(allowed, ".*") {
			continue
		}
		prefix := strings.TrimSuffix(allowed, ".*")
		if strings.HasPrefix(host, prefix+".") {
			return true
		}
	}
	return false
}

// CapabilityGrants parses the declared capabilities and enforces the API version
// split: a v2 capability in a v1 manifest is refused, because declaring it there
// would ask for a privilege the v1 contract never had. The reverse is allowed: a
// v2 manifest may still declare every v1 capability.
func (m Manifest) CapabilityGrants() (Grants, error) {
	grants, err := ParseCapabilities(m.Capabilities)
	if err != nil {
		return grants, err
	}
	if m.APIVersion < 2 {
		for _, name := range m.Capabilities {
			if RequiresPrivilege(strings.TrimSpace(name)) {
				return grants, fmt.Errorf("capability %q 需要 apiVersion 2，当前清单是 %d", strings.TrimSpace(name), m.APIVersion)
			}
		}
	}
	return grants, nil
}

// CapabilityNames returns the manifest capabilities in a stable order so the
// consent prompt and the stored grant do not churn between reads.
func (m Manifest) CapabilityNames() []string {
	grants, _ := m.CapabilityGrants()
	return grants.Names()
}

// DataDirName is the on-disk directory name under <dataDir>/plugins. The id is
// already restricted to [a-z0-9.-], so it cannot escape the parent.
func (m Manifest) DataDirName() string { return m.ID }

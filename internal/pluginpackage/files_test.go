package pluginpackage

import "testing"

func TestIsRuntimeFile(t *testing.T) {
	tests := []struct {
		name string
		want bool
	}{
		{"AGENTS.md", false},
		{"sub/AGENTS.md", false},
		{"README.md", false},
		{"RELEASE_NOTES.md", false},
		{".DS_Store", false},
		{"renderer.js.map", false},
		{"plugin.json", true},
		{"renderer.js", true},
		{"frame.js", true},
		{"settings.js", true},
		{"LICENSE", true},
		{"NOTICE", true},
		{"artwork/totoro.svg", true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			if got := IsRuntimeFile(test.name); got != test.want {
				t.Errorf("IsRuntimeFile(%q) = %t, want %t", test.name, got, test.want)
			}
		})
	}
}

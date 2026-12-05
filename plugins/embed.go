package plugins

import "embed"

//go:embed agent-config/LICENSE agent-config/plugin.json agent-config/renderer.js
//go:embed kct/LICENSE kct/NOTICE.md kct/plugin.json kct/renderer.js kct/settings.js
//go:embed model-config/LICENSE model-config/plugin.json model-config/renderer.js
//go:embed monitor/LICENSE monitor/NOTICE monitor/plugin.json monitor/renderer.js monitor/settings.js
var bundledFS embed.FS

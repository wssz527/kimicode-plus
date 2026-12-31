package plugins

import "embed"

//go:embed context-images/LICENSE context-images/plugin.json context-images/renderer.js
//go:embed kct/LICENSE kct/NOTICE.md kct/plugin.json kct/renderer.js kct/settings.js
//go:embed model-config/LICENSE model-config/plugin.json model-config/renderer.js
//go:embed monitor/LICENSE monitor/NOTICE monitor/plugin.json monitor/renderer.js monitor/settings.js monitor/assets/rive/rive.js monitor/assets/rive/rive.wasm monitor/assets/rive/kimi_avatar_web-PnsTWI-X.riv
var bundledFS embed.FS

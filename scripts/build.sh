#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# The slim core ships only the renderer bridge and the host-injected UI: the old
# standalone workbench (web/dist) is retired, and the minimal status page below
# is the only root document.
(cd web && npm ci && npm run build:renderer && npm run build:host && npm run build:sdk)
node plugins/monitor-src/build/bundle.mjs
mkdir -p dist
sh scripts/embed_webassets.sh
ldflags='-s -w'
if [ -n "${VERSION:-}" ]; then
  ldflags="$ldflags -X enhancedkimi/internal/server.Version=${VERSION#v}"
fi
CGO_ENABLED=0 go build -buildvcs=false -trimpath -ldflags="$ldflags" -o dist/enhanced-kimi ./cmd/enhanced-kimi
python3 scripts/notices.py

#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
# The slim core ships only the renderer bridge and the host-injected UI: the old
# standalone workbench (web/dist) is retired, and the minimal status page below
# is the only root document.
rm -rf internal/webassets/dist
mkdir -p internal/webassets/dist/host
touch internal/webassets/dist/.gitkeep
cp web/dist-host/enhancement.js internal/webassets/dist/host/enhancement.js
cp web/dist-host/enhancement.css internal/webassets/dist/host/enhancement.css
cat > internal/webassets/dist/index.html <<'HTML'
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light" />
    <meta name="referrer" content="no-referrer" />
    <title>KimiCode+ 核心状态</title>
    <link rel="icon" href="/favicon.svg" type="image/svg+xml" />
    <style>
      :root { color-scheme: light; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f4f6f9; color: #1f2933; font: 15px/1.7 -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif; }
      main { max-width: 34rem; padding: 3rem 1.5rem; }
      h1 { font-size: 1.25rem; margin: 0 0 .4rem; }
      code { background: #e6eaef; border-radius: 4px; padding: .1rem .35rem; font-size: .9em; }
      ul { padding-left: 1.2rem; }
      p, li { color: #4a5561; }
    </style>
  </head>
  <body>
    <main>
      <h1>KimiCode+ 核心服务正在运行</h1>
      <p>增强核心作为本机后台服务运行；设置、插件与对话界面都在官方 Kimi Code 客户端内，不在此页面。</p>
      <ul>
        <li>健康检查：<code>GET /enhance/v1/health</code></li>
        <li>插件管理：<code>GET /enhance/v1/plugins</code></li>
        <li>配对凭据：首次连接时由客户端引导完成</li>
      </ul>
      <p>独立浏览器直接打开本页不会通过安全校验，请通过官方客户端访问。</p>
    </main>
  </body>
</html>
HTML
cp -R web/public/. internal/webassets/dist/

# 防卡死提醒交接

`kimicode-plus.guard` · `1.0.7` · API v2 inline · 最低核心 `0.2.15`。官方按需签名安装，支持独立热更。发布包包含 `plugin.json`、`LICENSE` 和生成的 `renderer.js`，发布说明与本指南不进入运行时摘要。

## 维护入口

| 目录 | 职责 |
| --- | --- |
| [`../guard-src/src/model/`](../guard-src/src/model/) | 后台任务、工具循环和缓存命中下降判定，共用 Cockpit 的停滞规则 |
| [`../guard-src/src/services/`](../guard-src/src/services/) | RPC 截止和取消、Cockpit 命令退避、配置和人工处置 |
| [`../guard-src/src/state/`](../guard-src/src/state/) | 轮询与实时事件共同使用任务观察表，按覆盖情况更新告警 |
| [`../guard-src/src/ui/`](../guard-src/src/ui/) | 右栏、独立提醒条、上手文案和结果空态 |
| [`../guard-src/src/styles/guard.css`](../guard-src/src/styles/guard.css) | 右栏与浮层作用域样式 |
| [`../guard-src/src/entry/renderer.js`](../guard-src/src/entry/renderer.js) | SDK 装配、扫描协调、事件与释放 |

编辑源文件后从仓库根目录重新生成并核对发布包。构建复用 `web/` 的 esbuild，产物由宿主以 Blob URL 动态加载。跨插件依赖仅在构建时内联，运行时经公开命令同步。[发布与摘要交接](../AGENTS.md#插件改版的五项同步)

```sh
node plugins/guard-src/build/bundle.mjs
node plugins/guard-src/build/bundle.mjs --check
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-cockpit-guard-v2.test.js)
```

## 兼容契约

- `activity`、`sessions.list/view/history/open/abort`、`tasks.list/stop`、`cache.sessions/summary/turns` 沿用现有权限。保留 `taskStallMinutes` 等设置键、审计日志及三条公开命令。新增 `subagentStallMinutes`。
- Cockpit 缺席时进行有限重试，未被确认接收的高优提醒保留独立横幅。巡检覆盖不足时，面板显示受限的会话。
- 审计 P2-06 的沙箱迁移依赖宿主能力。当前沙箱上下文提供 `commands.list/invoke` 和受控 iframe，但缺少 Guard 所需的命令注册、右栏及浮层运行时挂载。最低核心兼容期保留 inline，待宿主提供并验证等效入口后再迁移。

首次检查超时时在原有时限内重试一次。数据不完整时给出提示，不再显示检查通过。

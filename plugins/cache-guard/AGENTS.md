# 缓存保活与续跑交接

| 项目 | 当前值 |
| --- | --- |
| 插件 ID、版本 | `kimicode-plus.cache-guard` · `1.0.3` |
| 发行 | 官方按需签名安装，支持独立热更新 |
| API、执行模式、最低核心 | `apiVersion: 2`，默认 `inline`，`minCoreVersion: 0.2.15` |
| 发行入口 | `renderer.js`，由 renderer 和 settings 共用 |

本目录维护缓存仪表盘、保活与续跑设置，以及会话工具栏。修改 `../cache-guard-src/` 后重新生成 `renderer.js`，按[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)交接目录元数据。`AGENTS.md` 和 `RELEASE_NOTES.md` 不计入运行时摘要和 ZIP。

## 契约与源码

- 使用 `ui:settings`、`ui:settings-slot`、`ui:composer-toolbar`、`ui:floating`、`metrics:read`、`automation:manage`、`recovery:manage`、`commands`。公开命令为 `kimicode-plus.cache-guard.sessionMenu`。
- `src/model/` 规范化策略、校验次数和格式化读数。`src/services/` 封装 `cache.*`、`automation.*`、`recovery.*`、`keepalive.session.*` 及按会话 ID 缓存最近的视图。
- `src/state/dashboard.js` 负责编辑保护、读数合并与接收 `cache`、`automation`、`keepalive`、`recovery` 事件。`src/state/session-menu.js` 绑定活跃会话、浮层实例和写入目标。
- `src/ui/` 维护仪表盘和浮层 DOM。`src/styles/cache-guard.css` 的样式按文档或 Shadow Root 引用计数。`src/entry/renderer.js` 提供 `activate`、`renderSettings` 和生命周期清理。
- 核心决定策略是否生效和保活何时执行。插件展示已上报的回执和用量。核心未返回具体下次执行时间或单条费用时，面板显示检查条件、记账用量和回执可用信息。

## 独立验证

从仓库根目录执行。

```sh
node plugins/cache-guard-src/build/bundle.mjs
node plugins/cache-guard-src/build/bundle.mjs --check
go test ./internal/desktop -run 'TestAutomation|TestNativeRecovery|TestIdleKeepAlive' -count=1
go test ./internal/plugins -run 'TestPluginAutomationSet|TestStage4ReviewEventScopeRecoveryForMetricsRead' -count=1
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-cache-guard-v2.test.js .test-build/web/tests/plugin-stage2.test.js .test-build/web/tests/cache-settings.test.js .test-build/web/tests/plugin-w1d-fixes.test.js .test-build/web/tests/ux-polish.test.js .test-build/web/tests/plugin-v2-controls.test.js)
```

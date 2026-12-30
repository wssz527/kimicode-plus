# 缓存保活与续跑交接

| 项目 | 当前值 |
| --- | --- |
| 插件 ID、版本 | `kimicode-plus.cache-guard` · `1.0.10` |
| 发行 | 官方按需签名安装，支持独立热更新 |
| API、执行模式、最低核心 | `apiVersion: 2`，默认 `inline`，`minCoreVersion: 0.2.38` |
| 发行入口 | `renderer.js`，由 renderer（右侧面板）与 settings 共用 |

本目录维护右侧面板「缓存保活」与全局缓存效率/续跑策略设置。修改 `../cache-guard-src/` 后重新生成 `renderer.js`，按[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)交接目录元数据。`AGENTS.md` 和 `RELEASE_NOTES.md` 不计入运行时摘要和 ZIP。

## 契约与源码

- 使用 `ui:entry`、`ui:right-panel`、`ui:settings`、`metrics:read`、`automation:manage`、`recovery:manage`、`commands`。公开命令为 `kimicode-plus.cache-guard.sessionMenu`。
- `src/model/` 规范化策略（含 `pinnedOnly` / `warmOnly`）、推导 1–8 小时滚轮对应次数并格式化白话状态与读数。`src/services/` 封装 `cache.*`、`automation.*`、`recovery.*`、`keepalive.session.*`、`keepalive.list` 及按会话 ID 缓存最近的视图。`keepalive.session.set` 的 `mode: "pin"` 只修改常驻标记和时长，无需重新签发手动租约。
- `src/state/dashboard.js` 负责编辑保护、读数合并与事件订阅；`src/state/session-lease.js` 绑定活跃会话 1–8 小时保活时长、常驻标记（pinned）与已标记会话列表同步。
- `src/ui/` 维护右侧面板双页签极简仪表盘（`dashboard.js`：保活与续跑 / 效果与记录）、单列小时滚轮当前会话卡（`session-card.js`）与默认收起的新手引导流程图（`guide.js`）。`src/styles/cache-guard.css` 按文档或 Shadow Root 引用计数。`src/entry/renderer.js` 提供 `activate`、`renderSettings` 和生命周期清理。
- 核心决定策略是否生效和保活何时执行。插件展示已上报的回执和用量。

## 独立验证

从仓库根目录执行。

```sh
node plugins/cache-guard-src/build/bundle.mjs
node plugins/cache-guard-src/build/bundle.mjs --check
go test ./internal/desktop -run 'TestAutomation|TestNativeRecovery|TestIdleKeepAlive' -count=1
go test ./internal/plugins -run 'TestPluginAutomationSet|TestStage4ReviewEventScopeRecoveryForMetricsRead' -count=1
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-cache-guard-v2.test.js .test-build/web/tests/cache-settings.test.js)
```

## 1.0.10 维护要点

官方 K3.2 Flash 的副本保活由核心执行。`cache.receipts` 返回 `forkProbe: true` 时在「最近动态」标记副本命中，原会话的命中情况由其真实请求单独统计。

读取失败或保存结果不明时保留提示，可手动刷新核对。切换账号后丢弃旧回执，不自动重复提交。 核心的 `pinned` 为可省略布尔字段，缺省表示未常驻。

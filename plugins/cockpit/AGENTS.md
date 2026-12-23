# 任务总览交接

`kimicode-plus.cockpit` · `1.0.11` · API v2 inline · 最低核心 `0.2.15`。官方按需签名安装，支持独立热更。发布包包含 `plugin.json`、`LICENSE` 和生成的 `renderer.js`，发布说明与本指南不进入运行时摘要。

## 维护入口

| 目录 | 职责 |
| --- | --- |
| [`../cockpit-src/src/model/`](../cockpit-src/src/model/) | 会话、任务进展、审批、Guard 告警归类，`stall-policy.js` 在两插件构建时内联 |
| [`../cockpit-src/src/services/`](../cockpit-src/src/services/) | 任务与会话 RPC、回合与活动归因、HUD 测量、设置和存储 |
| [`../cockpit-src/src/state/`](../cockpit-src/src/state/) | 单飞刷新、带序列的任务事件、按键更新和挂载生命周期 |
| [`../cockpit-src/src/ui/`](../cockpit-src/src/ui/) | 主区/右栏、悬浮窗、HUD、卡片和空态 |
| [`../cockpit-src/src/styles/cockpit.css`](../cockpit-src/src/styles/cockpit.css) | 宿主主题和不同尺寸的视图样式 |
| [`../cockpit-src/src/entry/renderer.js`](../cockpit-src/src/entry/renderer.js) | SDK 装配、挂载、命令与释放 |

编辑源文件后从仓库根目录重新生成并核对发布包。构建复用 `web/` 的 esbuild，产物由宿主以 Blob URL 动态加载。Guard 告警与设置使用现有公开契约，核心、其他插件及共享测试由相应所有者维护。[发布与摘要交接](../AGENTS.md#插件改版的五项同步)

```sh
node plugins/cockpit-src/build/bundle.mjs
node plugins/cockpit-src/build/bundle.mjs --check
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-cockpit-*.test.js .test-build/web/tests/plugin-pet-relay-cockpit.test.js)
```

## 兼容契约

- `sessions.list/view/open/approve/abort`、`tasks.list/stop` 和 `activity` 继续沿用既有能力。旧核心缺任务级进展时降级为中性运行状态。
- 主窗口注册 `kimicode-plus.cockpit.open`、`kimicode-plus.cockpit.toggleHud`、`kimicode-plus.cockpit.receiveGuardAlerts`，按需调用 `kimicode-plus.guard.alertSnapshot` 与 `kimicode-plus.guard.open`。Guard 快照按会话与任务去重，审批队列中的同一交互只出现一次。
- 保留 `stallMinutes`、`pollSeconds`、`hudAutoShow` 及 HUD 四个原有存储键。新增 `subagentStallMinutes`。`cockpit.hudGuardAlerts` 读取旧快照结构，新快照使用时间和会话存活过滤并限制为 24 KiB。
- HUD 保留紧凑模式的 40px、旧核心的 84px、四卡视口、主题同步和 `plugins-ekd` 设置入口。收起时保留展开和关闭两个非拖拽按钮。三组和四组计数的请求宽度分别从 272px 和 324px 起算，每多一位增加 7px，最多 376px。断连时请求 208px。
- 提示条关闭时同时清除操作反馈和当前同步错误。同一错误在本次激活期间保持静默，错误改变或同步成功后重新计入。异常会话只根据回合与状态证据重新归类。
- 手动关窗立即记下 `cockpit.floatingHudOpen=false`，取消本次重试和自动打开，手动重开后恢复自动行为。保留用户的 `hudAutoShow` 设置，卸载、系统关窗与初始化失败不清除偏好。主窗只可使用 HUD 关闭接口。子窗优先通过 `ctx.window.close()` 关闭自身，读到偏好从真变为假时也会自关，忽略启动时残留的假值。

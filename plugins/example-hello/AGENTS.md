# 示例插件维护交接

## 身份卡

- `kimicode-plus.example-hello`，示例插件，`1.0.0`。本地第三方插件模板，用于演示能力申请、侧栏、存储和设置子页。
- `apiVersion: 1`，`executionMode: inline`（清单缺省），`minCoreVersion` 未声明，`hostVersions: ["1.*"]`。
- 运行时文件为 `plugin.json`、`renderer.js`、`settings.js`、`LICENSE`。`entry.renderer` 与 `entry.settings` 为两个独立入口。
- `skippedPluginDir` 显式排除 `example-hello`；`loadDiskPlugins` 跳过该目录。示例不属于官方目录或签名安装通道。[`plugins/catalog.go:488`](../catalog.go#L488) · [`plugins/catalog.go:546`](../catalog.go#L546)

## 所有权与禁区

- 维护本目录。若后续需要构建源，放在独立 `plugins/example-hello-src/`，发布目录只放交付文件，每个入口保持自包含。
- 其他插件、Host UI、`internal/` 与 `cmd/` 交给各自所有者。官方改版跨目录交接见[五项同步](../AGENTS.md#插件改版的五项同步)。示例按本地模板维护。
- `IsRuntimeFile` 的 `AGENTS.md` 与 `RELEASE_NOTES.md` 排除规则用于官方打包和摘要。本地安装按第三方完整目录计算 `install_digest` 并经能力审查，源目录文件变化可能要求重新预览、覆盖安装和确认授权。[`internal/pluginpackage/files.go:8`](../../internal/pluginpackage/files.go#L8) · [`internal/plugins/install.go:81`](../../internal/plugins/install.go#L81) · [`internal/plugins/official.go:73`](../../internal/plugins/official.go#L73)

## 契约与跨层耦合

- 能力为 `ui:sidebar`、`ui:settings`、`storage`。业务能力由 `ctx` 提供，入口直接使用 DOM 创建展示元素。
- 无直接 `ctx.core` 业务动作、SDK 事件订阅或命令注册及调用。通过 `ctx.storage.get/set` 读写 `greetings`，核心对应 `storage.get`、`storage.set`。侧栏挂载在 `sidebar` 槽位，设置入口使用传入的 `element`。
- 保留 v1 兼容、激活次数与槽位重挂载的区分以及停用清理。设置页显示 `ctx.plugin.id`、`ctx.plugin.version` 和 `ctx.plugin.dataVersion`。
- `greetings` 缺失、旧值无法转为有效数字或读取失败时以零为起点。存储写入失败时仍可挂载本次提示，持久化结果以下次读回为准。[`renderer.js:5`](renderer.js#L5) · [`renderer.js:14`](renderer.js#L14)

## 代码地图

- 清单声明身份、两个入口与三项能力。[`plugin.json:2`](plugin.json#L2) · [`plugin.json:10`](plugin.json#L10)
- `activate(ctx)` 读取并处理旧计数，每次激活写入一次，通过 `ctx.ui.mount` 展示侧栏行，卸载时释放挂载句柄。[`renderer.js:4`](renderer.js#L4) · [`renderer.js:14`](renderer.js#L14) · [`renderer.js:16`](renderer.js#L16) · [`renderer.js:32`](renderer.js#L32)
- `renderSettings(ctx, element)` 挂载说明和身份卡，将节点清理函数返回给宿主。[`settings.js:4`](settings.js#L4) · [`settings.js:16`](settings.js#L16) · [`settings.js:21`](settings.js#L21)

## 已审计待修与小白体验优化索引

- 本例无独立优化清单。作为开发模板，保持本地安装、侧栏计数、打开设置和停用这四步可核对。[插件维护规范](../AGENTS.md) · [插件开发说明](../../docs/PLUGINS.md)
- 初次验证时看「示例插件：你好」的次数。重挂侧栏保持次数，停用后再次启用增加一次，设置页展示同一安装的身份与 API 版本。
- 若扩展示例，先保持计数、两个入口和可观察的清理，再将复杂逻辑放进独立源树。

本地试用时从插件管理选择该目录，核对清单和能力后安装，再手动启用。旧版随核心安装的记录可以保留，旧的官方恢复路径受目录门禁约束。[`bundled_test.go:135`](../../internal/plugins/bundled_test.go#L135)

## 独立验证命令

从仓库根目录运行。Go 覆盖示例从默认包移除后的历史安装与本地授权。

前端测试覆盖 v1 使用的通用槽位、存储与设置生命周期。

```sh
go test ./internal/plugins -run 'Test(ExampleHelloRemovedFromBundledKeepsExistingInstallAndRefusesRestore|InstallRejectsUndeclaredGrant)$' -count=1
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-runtime.test.js)
```

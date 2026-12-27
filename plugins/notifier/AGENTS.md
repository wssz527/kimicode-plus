# 消息推送与提示音维护交接

- `kimicode-plus.notifier` · `1.1.6`。按需签名安装的官方插件，支持独立热更新。
- `apiVersion: 2`，默认 `inline`，`minCoreVersion: 0.2.15`，宿主 `1.*`。运行时文件为 `plugin.json`、`renderer.js` 和 `LICENSE`。
- 修改 [独立源树](../notifier-src/AGENTS.md)后重新生成 `renderer.js`。其他插件、Host UI、`internal/`、`cmd/` 交给各自所有者。版本和摘要按[五项同步](../AGENTS.md#插件改版的五项同步)交接，维护与发布说明不进入运行时摘要或 ZIP。

## 宿主契约

- `renderer.js` 同时提供 `activate` 和 `renderSettings`，保留已有工具函数导出。`notifier-panel` 进入右栏，设置页可复用已激活控制器。
- 动作包括 `sessions.list`、`notify.channel.status`、`notify.channel.save`、`notify.channel.delete`、`notify.channel.send`。自定义铃声通过 `ctx.storage.blobs` 读写。
- 订阅 `activity`、`recovery`、当前 `session:<id>` 和 `ekd:active-session`，注册 `kimicode-plus.notifier.open`、`kimicode-plus.notifier.test`。
- 渠道配置键为 `notifier.config`，审计键为 `notifier.auditLog`。渠道配置保存凭据存在状态，明文由 `notify.channel.*` 交给凭据库。详细验收见[插件审计积压](../../docs/PLUGIN_AUDIT_BACKLOG.md#notifier)。

```sh
node plugins/notifier-src/build/bundle.mjs
node plugins/notifier-src/build/bundle.mjs --check
```

回归运行 `web/tests/plugin-notifier.test.ts`、`web/tests/plugin-notifier-v2.test.ts` 与 `web/tests/settings-hierarchy.test.ts`。共享工作区使用独立的 TypeScript 输出目录，并从 `web/` 运行编译后的测试。

## 1.1.6 维护要点

区分提问和审批。用户提问、未知类型和已结束的交互不再触发审批推送，兼容旧版缺少类型的事件。

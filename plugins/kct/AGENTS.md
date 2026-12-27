# 思考翻译维护交接

| 项目 | 当前值 |
| --- | --- |
| 插件 ID、版本 | `kimicode-plus.kct` · `1.0.13` |
| 发行 | 默认内嵌官方插件，支持独立签名热更新 |
| API、执行模式、最低核心 | `apiVersion: 1`，默认 `inline`，`minCoreVersion: 0.2.15` |
| 运行时文件 | `plugin.json`、`LICENSE`、`NOTICE.md`、`renderer.js`、`settings.js` |

修改 [独立源树](../kct-src/AGENTS.md)后重新生成两个入口。其他插件、Host UI、`internal/`、`cmd/` 由各自所有者维护。包版本、内容摘要及历史记录按[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)交接。`AGENTS.md` 与 `RELEASE_NOTES.md` 不进入 ZIP 和运行时摘要。

- `renderer.js` 导出 `activate`、`removeStyles`。`settings.js` 导出 `renderSettings`。思考段落通过 `ctx.ui.decorate("thinking")` 挂载，支持原生与增强段落。
- 现有能力来自 `plugin.json`。凭据名固定为 `translator`，经 `credentials.list`、`credentials.save`、`credentials.delete` 管理，由核心在自定义端点请求中注入。保留迁移写入的设置键和核心端点确认字段。
- 内置及自定义翻译使用 `ctx.net.fetch`。两个入口以 `ekdp-kct:settings` 和 `ekdp-kct:cache` 同步。存储保留 `cache.e.v1:` 分片与既有索引键，清除时也清理更早的 `cache.v1`。
- 详细验收对照见[插件审计积压](../../docs/PLUGIN_AUDIT_BACKLOG.md#kct)。

```sh
node plugins/kct-src/build/bundle.mjs
node plugins/kct-src/build/bundle.mjs --check
```

回归运行 `web/tests/kct-plugin.test.ts`、`web/tests/plugin-kct-v2.test.ts` 与 `web/tests/settings-hierarchy.test.ts`。共享工作区使用独立的 TypeScript 输出目录，并从 `web/` 运行编译后的测试。

## 1.0.13 维护要点

增加「复制译文」。仅复制当前译文，保留代码与换行，复制失败时可手动选择，不会重新翻译。

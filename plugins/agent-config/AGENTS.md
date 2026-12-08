# 子代理与权限维护交接

`kimicode-plus.agent-config` 1.0.3 是默认内嵌的官方插件，也支持独立签名热更新。最低核心版本为 `0.2.15`，使用 API v2 的 inline 模式。设置页和官方 `agent-subagent`、`agent-permissions` 槽共用同一个 `renderer.js` 产物。

## 源码和契约

| 源码 | 职责 |
| --- | --- |
| [`model/`](../agent-config-src/src/model) | 归一化模型键、校验和模拟权限规则、处理毫秒超时。Profiles 构建时直接复用这三份模型模块。 |
| [`services/agents.js`](../agent-config-src/src/services/agents.js) | 解析 `agents.pool.get` 和 `agents.rules.get` 响应，适配 `ctx.models.list` 和 `models.list`。 |
| [`state/`](../agent-config-src/src/state) | 池及权限草稿转换、刷新代次、配置变更通知和冲突处理。 |
| [`ui/`](../agent-config-src/src/ui) 和 [`styles/settings.css`](../agent-config-src/src/styles/settings.css) | 两处设置区与共享控件。模型行通过手柄或键盘排序，权限规则按界面顺序模拟。 |
| [`entry/renderer.js`](../agent-config-src/src/entry/renderer.js) | 登记 `kimicode-plus.agent-config.open` 并挂载官方设置槽与插件详情设置。 |

`agents.pool.set` 和 `agents.rules.set` 使用草稿首次编辑时的 revision。比较冲突会读取且展示最新配置，用户可放弃草稿、保留草稿，或明确确认覆盖所展示的版本。后者仍由核心校验 revision。模块内直接通知已挂载表面，DOM 和跨窗消息仅携带变更范围，读取继续走核心权限桥。

本目录和 `agent-config-src/` 归本插件维护。目录登记及当前与历史内容摘要按[插件改版同步](../AGENTS.md#插件改版的五项同步)交接给核心所有者。`AGENTS.md` 和 `RELEASE_NOTES.md` 由打包器排除。

## 构建和验证

从仓库根目录执行。构建使用 `web/` 的 esbuild 依赖。

```sh
node plugins/agent-config-src/build/bundle.mjs
node plugins/agent-config-src/build/bundle.mjs --check
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-agent-profiles-v2.test.js .test-build/web/tests/plugin-stage2.test.js)
go test ./internal/desktop -run 'TestAgents(Pool|Rules)' -count=1
```

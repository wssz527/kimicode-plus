# 桌面宠物维护交接

## 身份卡

- `kimicode-plus.pet`，桌面宠物，`1.0.8`。按需签名安装的官方扩展，支持独立热更。
- `apiVersion: 2`，`executionMode: inline`（清单缺省），`minCoreVersion: 0.2.15`，`hostVersions: ["1.*"]`。
- 官方运行时文件集含 `plugin.json`、`renderer.js`、`LICENSE`。默认 7 款内置形象由 `renderer.js` 内嵌无损 WebP 图集 `BUILTIN_ARTWORK` 自包含绘制；历史未被引用的 `artwork/*.svg` 已于 `1.0.6` 移至 `plugins/pet-src/artwork/` 作为源资产归档，不再随发行包重复打包。

## 所有权与禁区

- 维护本目录及独立源树 [pet-src](../pet-src/AGENTS.md)。禁止直接手改生成的 `renderer.js`，请编辑 `plugins/pet-src/src/` 后运行 `node plugins/pet-src/build/bundle.mjs` 生成并通过 `--check` 核对。
- 其他插件、Host UI、`internal/` 与 `cmd/` 交给各自所有者。改版按[五项同步](../AGENTS.md#插件改版的五项同步)交接（`plugins/catalog.go` 的版本与内容摘要由核心所有者同步）。
- [`internal/pluginpackage.IsRuntimeFile`](../../internal/pluginpackage/files.go#L8) 排除 `AGENTS.md` 与 `RELEASE_NOTES.md`。两份文档不进入官方 `ContentDigest` 和 ZIP 文件集合。

## 契约与跨层耦合

- 能力为 `ui:floating`、`ui:entry`、`ui:right-panel`、`sessions:read`、`storage`、`storage:blob`、`commands`（严禁在热更中扩充能力或新增 `activationEvents`）。`pet-panel` 进入形象库与设置，悬浮宠物挂到 `floating`。
- 业务动作 `sessions.list`、`sessions.view`、`sessions.open`。图集经 `ctx.storage.blobs` 使用 `storage.blob.list`、`storage.blob.get`、`storage.blob.put`、`storage.blob.delete`、`storage.blob.importZip`。
- 订阅浮层可见时的 `session:<id>`（含当前会话和近期候选），监听 `ekd:active-session` 和 `visibilitychange`；当订阅能力缺失或订阅失败时自动降级为 12s→60s 低频指数退避回读，隐藏或卸载时停止。
- 读写 `visible`、`size`、`dockToEdge`、`linkSessions`、`patrolEnabled`、`pet.position`、`pet.activeSource`、`pet.sheetConfigs`、`pet.motionMode`、`pet.onboardingDismissed`。前五项同时供声明式设置使用。
- 注册 `kimicode-plus.pet.open`、`kimicode-plus.pet.toggle`。可调用任务总览命令 `kimicode-plus.cockpit.open`，并处理未安装或命令失败。
- Host UI 三处通过固定插件 ID 保留 widget 层级。迁移应同时兼容现行 ID 选择器与宿主 widget 层级，回归遮罩、横幅和其他浮层叠放。[`slot-engine.ts:72`](../../web/src/host/slot-engine.ts#L72) · [`kit.ts:102`](../../web/src/plugin-runtime/ui/kit.ts#L102) · [`kit.css:703`](../../web/src/plugin-runtime/ui/kit.css#L703)

## 构建与验证命令

```sh
node plugins/pet-src/build/bundle.mjs
node plugins/pet-src/build/bundle.mjs --check
```

隔离测试请使用 `work/` 下的独立 tsconfig 继承 `web/tsconfig.test.json`，编译并实跑 `web/tests/plugin-pet-v2.test.ts` 与 `web/tests/plugin-pet-relay-cockpit.test.ts`，测试完毕后清理临时目录。

## 1.0.8 维护要点

右键点击桌宠或选择「看看任务」即可查看最近状态，优先恢复审批和异常气泡。沿用已有任务数据。列表与详情回读按会话核对 `eventSeq` 和 `refreshSeq`，保留请求发出后收到的事件。下一次读取可移除消失的会话，仅在收到对应 `interaction.ended` 时提示审批已处理。

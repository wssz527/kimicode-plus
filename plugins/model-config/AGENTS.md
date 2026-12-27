# 模型能力配置交接

`kimicode-plus.model-config` · `1.1.0` · API 2 inline · 最低核心 `0.2.36`。这是四个默认内嵌的官方插件之一，可独立签名热更新。`plugin.json`、`LICENSE`、`renderer.js` 为运行时文件，renderer 与 settings 共用同一自包含入口。

## 编辑边界

只维护本目录的清单、发布说明、生成入口、独立源树和专属回归用例。涉及核心、宿主或官方目录的修改交给对应所有者。[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)。

| 源码路径 | 职责 |
| --- | --- |
| `../model-config-src/src/model/` | 模型归一化、草稿差异、精确 Token 换算 |
| `../model-config-src/src/services/` | 供应商读写与目录建议、官方表列和身份识别 |
| `../model-config-src/src/state/` | 单调序号、模型键互斥、事件合并、共享的有界读回缓存 |
| `../model-config-src/src/ui/` | 公用编辑组件、键控总览、表格工具条与抽屉（`table-drawer.js`）、官方「高级」小弹窗扩展面板与监听（`dialog-enhance.js`） |
| `../model-config-src/src/styles/` | 宿主主题与 Shadow DOM 样式生命周期 |
| `../model-config-src/src/entry/renderer.js` | 插件挂载、打开命令、清理与兼容导出 |

## 接口和兼容

- 能力 `ui:settings`、`ui:provider-form`、`models:read`、`models:write`、`commands`。核心动作 `models.list`、`providers.modelSuggestion`、`providers.catalogStatus`、`providers.catalogRefresh`、`providers.resolveModelPreview`、`providers.discoverModels`、`providers.updateModel`、`providers.updateModels`，命令 `kimicode-plus.model-config.open`。
- 不写插件存储。总览和供应商槽位按运行时 `core` 共享快照，监听 `ekdp-mc:models-updated`、`ekd:config-saved`、`ekd:official-config-changed`。仅在旧核心未提供版本和上限时使用输出缓存，缓存最多 256 个模型。
- 核对官方表时同时检查列语义、行结构、供应商 ID 和核心中的模型键。无法确认时提供安全总览。回写原生上下文前再次核对当前表和行，保留用户正在改的原生输入。按 `models.slashKey` 保留旧核心斜杠模型写入与提示。
- 官方 1.8.0+ 模型表为四列固定网格：第 4 列 `<span class="pmt-actions">` 内含「高级」与删除两个按钮（managed 行是空 `<span>`），点击「高级」Teleport 到 `document.body` 下的 `.ui-dialog.pmad-panel`（`.pmad` 内含模型 ID、上下文/最大输出、`.pmad-efforts`、`.pmad-cap` 开关和 `.ui-dialog__foot` 取消/确认）。此时 `table-drawer.js` 进入 `nativeGrid` 模式（表打 `data-ekdp-mc-native-grid="1"`，不扩列、不插行内复选框，批量模式点行选中），`dialog-enhance.js` 的 `mountModelDialogWatcher` 在弹窗 `.ui-dialog__body` 末尾注入扩展面板。
- 官方四列表单中的高级弹窗、批量模板与目录建议统一写入 `pending-drafts`，新建使用 `__new__`，已有表单使用供应商 ID。由 Host UI 的 `provider_enhance.js` 在外层保存时合并。编辑请求在 `providers.saveOfficialForm` 顶层携带 `opening` 和 `expectedModels`，版本和原始模型名不进入官方载荷。关闭表单释放对应草稿。独立总览与旧表格保留单条及批量直存，传递 `expectedRevision`。
- `default_effort` 只读，`off_effort` 仅能设置非空值。由注册表管理或无法确认来源的模型只读。

- 只在主窗监听可见的模型弹窗，原行和供应商身份必须唯一。改名只暂存，拒绝覆盖已有同名模型。思考等级逐个等待原生输入框就绪再填入，同步清空状态和上下文数值，失败时保留弹窗。直存带 `expectedLimits`，上限与其他窗口变更冲突时核心在写入前拒绝。成功刷新后列表中的同键记录取代旧的保存回执。

## 本地验证

```sh
node plugins/model-config-src/build/bundle.mjs
node plugins/model-config-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-model-config-v2.test.js .test-build/web/tests/plugin-model-config-table.test.js .test-build/web/tests/plugin-model-config-dialog.test.js .test-build/web/tests/provider-enhance.test.js)
go test ./internal/desktop -run 'Test(UpdateProviderModel|ModelSuggestion|ModelsListAndProviderWrite|SaveOfficialProviderForm)' -count=1
go test ./plugins -run '^TestOfficialCatalogMatchesCurrentPluginPackages$' -count=1
```

## 1.1.0 维护要点

发现模型时未勾选覆盖手动配置，将保留手动关闭的思考设置。普通编辑、高级弹窗、批量模板和目录建议均不生成 `adaptive_thinking`，已有值由核心兼容处理。目录补全遇到写入占用会提示稍后再试。

# 模型能力配置交接

`kimicode-plus.model-config` · `1.0.7` · API 2 inline · 最低核心 `0.2.33`。这是四个默认内嵌的官方插件之一，可独立签名热更新。`plugin.json`、`LICENSE`、`renderer.js` 为运行时文件，renderer 与 settings 共用同一自包含入口。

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
- 不写插件存储。总览和供应商槽位按运行时 `core` 共享快照，监听 `ekdp-mc:models-updated`、`ekd:config-saved`、`ekd:official-config-changed`。输出上限只在核心省略字段时用共享缓存，缓存最多 256 个模型。
- 核对官方表时同时检查列语义、行结构、供应商 ID 和核心中的模型键。无法确认时提供安全总览。回写原生上下文前再次核对当前表和行，保留用户正在改的原生输入。按 `models.slashKey` 保留旧核心斜杠模型写入与提示。
- 官方 1.8.0+ 模型表为四列固定网格：第 4 列 `<span class="pmt-actions">` 内含「高级」与删除两个按钮（managed 行是空 `<span>`），点击「高级」Teleport 到 `document.body` 下的 `.ui-dialog.pmad-panel`（`.pmad` 内含模型 ID、上下文/最大输出、`.pmad-efforts`、`.pmad-cap` 开关和 `.ui-dialog__foot` 取消/确认）。此时 `table-drawer.js` 进入 `nativeGrid` 模式（表打 `data-ekdp-mc-native-grid="1"`，不扩列、不插行内复选框，批量模式点行选中），`dialog-enhance.js` 的 `mountModelDialogWatcher` 在弹窗 `.ui-dialog__body` 末尾注入扩展面板。
- 扩展面板对**已保存模型**走 `providers.updateModel` 直接落库并读回核对（`edit` 带 `thinking`、`support_efforts`、`default_effort`、`off_effort`、`adaptive_thinking`、`dynamic_tools`、`max_context_size`、`max_output_size` 与 `capabilities`），保存后重放官方「确定」点击把官方 5 个字段写回 Vue `row` 并关闭；对**未保存/新建模型**写入 `pending-drafts`（`scopeKey` 为 `providerId` 或新建表单的 `__new__`），由 `provider_enhance.js` 分别在编辑 PUT 和新建 POST 时合并并保留 `opening` 原始快照防外部并发覆盖。未修改（`dirty === false`）时不拦截官方「确定」。托管模型只读展示且不可保存。

- 只在主窗监听可见的模型弹窗，原行和供应商身份必须唯一。改名只暂存，拒绝覆盖已有同名模型。思考等级逐个等待原生输入框就绪再填入，先同步默认等级、清空状态和上下文数值，失败时保留弹窗。直存带 `expectedLimits`，上限与其他窗口变更冲突时核心在写入前拒绝。成功刷新后列表中的同键记录取代旧的保存回执。

## 本地验证

```sh
node plugins/model-config-src/build/bundle.mjs
node plugins/model-config-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-model-config-v2.test.js .test-build/web/tests/plugin-model-config-table.test.js .test-build/web/tests/plugin-model-config-dialog.test.js .test-build/web/tests/provider-enhance.test.js)
go test ./internal/desktop -run 'Test(UpdateProviderModel|ModelSuggestion|ModelsListAndProviderWrite|SaveOfficialProviderForm)' -count=1
go test ./plugins -run '^TestOfficialCatalogMatchesCurrentPluginPackages$' -count=1
```

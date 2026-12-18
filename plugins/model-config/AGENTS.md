# 模型能力配置交接

`kimicode-plus.model-config` · `1.0.6` · API 2 inline · 最低核心 `0.2.30`。这是四个默认内嵌的官方插件之一，可独立签名热更新。`plugin.json`、`LICENSE`、`renderer.js` 为运行时文件，renderer 与 settings 共用同一自包含入口。

## 编辑边界

只维护本目录的清单、发布说明、生成入口、独立源树和专属回归用例。涉及核心、宿主或官方目录的修改交给对应所有者。[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)。

| 源码路径 | 职责 |
| --- | --- |
| `../model-config-src/src/model/` | 模型归一化、草稿差异、精确 Token 换算 |
| `../model-config-src/src/services/` | 供应商读写与目录建议、官方表列和身份识别 |
| `../model-config-src/src/state/` | 单调序号、模型键互斥、事件合并、共享的有界读回缓存 |
| `../model-config-src/src/ui/` | 公用编辑组件、键控总览、表格工具条与抽屉 |
| `../model-config-src/src/styles/` | 宿主主题与 Shadow DOM 样式生命周期 |
| `../model-config-src/src/entry/renderer.js` | 插件挂载、打开命令、清理与兼容导出 |

## 接口和兼容

- 能力 `ui:settings`、`ui:provider-form`、`models:read`、`models:write`、`commands`。核心动作 `models.list`、`providers.modelSuggestion`、`providers.catalogStatus`、`providers.catalogRefresh`、`providers.resolveModelPreview`、`providers.discoverModels`、`providers.updateModel`、`providers.updateModels`，命令 `kimicode-plus.model-config.open`。
- 不写插件存储。总览和供应商槽位按运行时 `core` 共享快照，监听 `ekdp-mc:models-updated`、`ekd:config-saved`、`ekd:official-config-changed`。输出上限只在核心省略字段时用共享缓存，缓存最多 256 个模型。
- 核对官方表时同时检查列语义、行结构、供应商 ID 和核心中的模型键。无法确认时提供安全总览。回写原生上下文前再次核对当前表和行，保留用户正在改的原生输入。按 `models.slashKey` 保留旧核心斜杠模型写入与提示。

## 本地验证

```sh
node plugins/model-config-src/build/bundle.mjs
node plugins/model-config-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-model-config-v2.test.js .test-build/web/tests/plugin-model-config-table.test.js .test-build/web/tests/provider-enhance.test.js)
go test ./internal/desktop -run 'Test(UpdateProviderModel|ModelSuggestion|ModelsListAndProviderWrite|SaveOfficialProviderForm)' -count=1
go test ./plugins -run '^TestOfficialCatalogMatchesCurrentPluginPackages$' -count=1
```

# 提示词与收藏维护交接

## 发行和维护

- `kimicode-plus.snippets` 版本 `1.0.6`，按需签名安装、独立热更。`apiVersion: 2`，`executionMode: inline`（清单缺省），`minCoreVersion: 0.2.15`，`hostVersions: ["1.*"]`。
- 运行时包包含 `plugin.json`、`renderer.js`、`LICENSE`。在 [独立源树](../snippets-src/) 修改源码后，使用 `node plugins/snippets-src/build/bundle.mjs` 生成单文件 ESM，`--check` 逐字节核对。构建复用 `web/` 已安装的 esbuild。
- 目录元数据和运行时摘要由核心所有者按[五项同步](../AGENTS.md#插件改版的五项同步)登记。`AGENTS.md` 和 `RELEASE_NOTES.md` 由 [`IsRuntimeFile`](../../internal/pluginpackage/files.go#L8) 排除在摘要和 ZIP 之外。

## 宿主和存储契约

- 能力为 `ui:entry`、`ui:right-panel`、`ui:composer-toolbar`、`sessions:read`、`sessions:history`、`storage`、`commands`。`snippets-panel` 打开右侧面板，工具栏用于快速插入提示词。
- 使用 `sessions.view`、`sessions.history`、`sessions.open`。命令为 `kimicode-plus.snippets.open`、`kimicode-plus.snippets.export`，不需要 SDK `eventScopes`。
- `snippets_prefs_v1` 保存路径遮盖偏好及卡片主题。`snippets_prompt_index_v1`、`snippets_bookmark_index_v1` 的 v3 索引用 ID 和槽号指向对应条目。变更先写入该条目的备用槽，再更新索引，最后回收旧槽。单值以 JSON UTF-8 序列化计，必须小于 28 KiB。
- 支持读取旧单键 `snippets_prompts_v1`、`snippets_bookmarks_v1`、旧 ID 分片和 v2 代际分片。迁移读回新分片后提交索引并回收旧键。旧插件版本无法读取 v3 索引。迁移时永久遮盖旧书签里的已知路径与凭据，并保留安全的标题、备注、标签与时间字段。
- 宿主提供 `ctx.redact` 时先应用宿主规则，再应用本地补充规则。宿主不可用时显示降级提示。导出前需要确认当前预览，改变选中内容、来源、格式或脱敏设置后重新复核。
- Composer 优先调用宿主可选插入 API，既有宿主通过 textarea 或 contenteditable 的选区插入。无法核验插入时提供剪贴板回退和重试提示。

## 代码地图

| 独立源树 | 职责 |
| --- | --- |
| [`src/entry/renderer.js`](../snippets-src/src/entry/renderer.js) | 宿主注册、样式注入、生命周期、运行时导出 |
| [`src/model`](../snippets-src/src/model/) | 凭据与路径规则、会话摘录、搜索排序 |
| [`src/services`](../snippets-src/src/services/) | 分片提交和旧库读取、偏好、编辑器与剪贴板适配 |
| [`src/state`](../snippets-src/src/state/) | 会话及界面状态、提示词与书签、使用计数、导出摘要和下载生命周期 |
| [`src/ui`](../snippets-src/src/ui/) | 面板、列表和编辑器、收藏、导出复核、分享卡及快捷菜单 |
| [`src/styles/snippets.css`](../snippets-src/src/styles/snippets.css) | 插件局部样式 |

## 独立验证

从仓库根目录运行以下命令。测试直接导入发行 ESM。

```sh
node plugins/snippets-src/build/bundle.mjs
node plugins/snippets-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-snippets-v2.test.js)
```

既有共享测试 `web/tests/plugin-redact.test.ts` 由集成阶段更新。收藏导出用例需确认预览后再复制，校验 `[PATH]`，关闭路径遮盖后仍应保留旧书签已经写入的遮盖标记。存储用例的假宿主须保留 `storage.set` 的数据，供迁移流程读回。

## 1.0.6 维护要点

变量填写绑定来源会话。切走时保留输入，切回后可继续插入，也可以主动复制。

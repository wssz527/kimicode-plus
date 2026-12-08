# 外观微调维护交接

## 身份卡

- `kimicode-plus.tweaks`，外观微调，`1.0.3`。按需签名安装的官方扩展，支持独立热更。
- `apiVersion: 2`，`executionMode: inline`（清单缺省），`minCoreVersion: 0.2.15`，`hostVersions: ["1.*"]`。
- 运行时文件为 `plugin.json`、`renderer.js`、`LICENSE`。`renderer` 和 `settings` 共用 `renderer.js`，清单声明 `settingsSchema`。
- 源码位于独立构建源树 [tweaks-src](../tweaks-src/AGENTS.md)，发行 `renderer.js` 由 `node plugins/tweaks-src/build/bundle.mjs` 生成。

## 所有权与禁区

- 维护本目录及独立源树 `plugins/tweaks-src/`。源树、测试与构建脚本放在发行目录外，构建输出为自包含的 `renderer.js`。
- 其他插件、Host UI、`internal/` 与 `cmd/` 交给各自所有者。改版按[五项同步](../AGENTS.md#插件改版的五项同步)交接。
- [`internal/pluginpackage.IsRuntimeFile`](../../internal/pluginpackage/files.go#L8) 排除 `AGENTS.md` 与 `RELEASE_NOTES.md`。两份文档不进入官方 `ContentDigest` 和 ZIP 文件集合。

## 契约与跨层耦合

- 能力为 `ui:settings`、`storage`。无业务核心动作、SDK `eventScopes`、注册或调用的跨插件命令。窗口内用 `ekdp-tweaks:updated` 同步设置预览，监听浏览器 `storage` 事件时过滤非本插件键名并通过微任务合并重载，另监听 `document` 的 `visibilitychange` 在隐藏恢复后补检侧栏安全状态。
- 插件读取 `widescreen`、`chatMaxWidth`、`sidebarTidy`、`accentPreset`、`customAccentHex`、`compactDensity`、`subtleCodeFontScale`、`bodyFontScale`、`density`、`cornerStyle`。宿主声明式表单写入这些键，插件设置入口逐项探测 `.ekdp-schema-header form` 与 `[data-ekdp-field-key]`，字段缺失时保留已生效值并安全降级提示。
- 宿主样式写入 `document.head` 的 `style[data-ekdp-tweaks="1"]`，每次写入按实际挂载节点文本判等以抵御宿主重建 `head`；自定义变量收敛至 `--ekdp-tweaks-*` 名空间；预览卡自身样式独立作用域内嵌于 `.ekdp-tweaks-preview`。
- 侧栏整理与 Monitor 通过 `document.documentElement` 的 `ksb-sidebar-tidy` 类和 `data-ekdp-sidebar-tidy-owners` 建立共享所有权：自身仅登记/移除 `"tweaks"`，CSS 通过 `html.ekdp-tweaks-sidebar-tidy:not(.ksb-sidebar-tidy)` 避免规则重复叠加，并在设置预览区提示 Monitor 同时开启的情形。

## 构建与独立验证

从仓库根目录运行，覆盖单文件产物一致性、包摘要、设置授权与全量回归：

```sh
node plugins/tweaks-src/build/bundle.mjs
node plugins/tweaks-src/build/bundle.mjs --check
go test ./plugins -run '^TestOfficialCatalogMatchesCurrentPluginPackages$' -count=1
go test ./internal/plugins -run '^TestStorageRequiresTheStorageGrant$' -count=1
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-tweaks-v2.test.js && node --test --test-name-pattern='^tweaks ' .test-build/web/tests/plugin-pet-relay-cockpit.test.js)
```

# 官方插件源码、核心元数据与发布交接

先读[根级插件发布契约](../AGENTS.md)。本目录有核心负责的根级 Go 包、21 个官方插件、源码树和示例树。单插件会话只编辑自己领用的包和已声明的源树。版本、摘要及显示元数据交接给相应所有者。

| 范围 | 现有内容 | 归属 |
| --- | --- | --- |
| 根级核心元数据 | `catalog.go`、`embed.go`、`registry.go`、`official_keys.go`，由 `catalog_test.go` 校验一致性 | 核心。分别负责目录、当前与历史摘要及磁盘读取；内嵌文件表；默认内嵌包加载；官方 Ed25519 公钥 |
| 默认内嵌的四个官方插件 | `agent-config`、`kct`、`model-config`、`monitor` | 包独立维护。核心首次释放使用这四个内嵌快照，卸载保留 tombstone |
| 其余 17 个按需签名安装包 | `accounts`、`browser-ext`、`cache-guard`、`cockpit`、`diagnostics`、`guard`、`ledger`、`notifier`、`pass`、`pet`、`planner`、`profiles`、`relay`、`scheduler`、`snippets`、`tweaks`、`worktree` | 包独立维护，皆可独立签名热更。签名清单的历史兼容 `plugins` 分段与默认内嵌名单是两项不同设置 |
| 独立构建源树 | 全部 21 个官方插件均已独立拆分源树 `plugins/<name>-src/`（含 `monitor-src/{src,vendor,patches,build}/` 与 `vendor.lock`，以及其余 20 个插件的 `<name>-src/{src,build}/`） | 各插件源码与兼容构建入口；构建实现统一位于 `plugins/build/`，维护源头后再生成对应发布包。`catalog.go` 自动跳过共享构建目录 `build/` 与所有 `*-src` 目录 |
| 示例 | `example-hello/` | 本地插件模板，`catalog.go` 明确从官方磁盘加载排除 |

### 插件改版的五项同步

1. 核对本插件 `plugin.json` 的版本、`minCoreVersion`、`hostVersions`、入口、能力和贡献点。涉及权限变化时走微内核审查，维持既有安装来源隔离。
2. 更新本插件 `RELEASE_NOTES.md`。发布工具把根级说明作为签名清单元数据读取，说明和 `AGENTS.md` 均从运行时文件集合排除。
3. 更新 `plugins/catalog.go` 中的 `CurrentOfficialDigests`。名称、版本、兼容范围与能力直接来自编译时固定的 `plugin.json`。新增按需插件还需将清单登记到 `catalogFS`，并补充 `catalogEntry` 的分类、入口和推荐标记。用实际运行时文件计算摘要，将原版本与摘要保留到 `historicalDigests` 对应插件下供既有安装核验；`TestOfficialCatalogMatchesCurrentPluginPackages` 核对全量目录。
4. 核对 `web/src/lib/pluginCatalog.ts` 中重叠的分类、名称、入口提示、推荐与显示元数据，改动时交给 Host UI 所有者同步。仅变更包版本时核对前端运行时数据来源即可。
5. 核对 `embed.go` 与 `scripts/notices.py`。默认包增加、改名或移除运行时文件时调整显式嵌入表；内嵌范围、第三方依赖或许可证变化时核对 notices 收录，保留插件自身 `LICENSE`、`NOTICE` 或 `NOTICE.md`。

### 模块化源码与单文件发布

21 个官方插件共用 `plugins/build/` 构建期实现：`config.mjs` 声明每个源树的入口、产物和差异选项，`cli.mjs` 执行 esbuild、单文件门禁和原子发布，`monitor.mjs` 保留 vendor 锁、临时补丁、Rive 与 `NOTICE` 专用流程。各源树的 `build/bundle.mjs` 只保留三行兼容入口，原命令不变。构建实现不进入任何发行包，也不形成运行时跨插件依赖。

计划拆分的插件将源树与发布树分开，源树内按 `src/model`（类型、解析和纯规则）、`src/services`（SDK 调用与持久化适配）、`src/state`（唯一运行状态和订阅处理）、`src/ui`（挂载、视图及清理）、`src/styles`（局部样式与主题）组织。入口只负责装配与生命周期。每个已声明的 `renderer.js`、`frame.js` 或 `settings.js` 都由构建独立合并成可加载的单文件。各包的目标源树位置见[插件审计积压](../docs/PLUGIN_AUDIT_BACKLOG.md#官方插件逐项积压)，当前验证入口见各目录交接指南。

当前打包会递归收取插件发行目录里的普通文件，`src/`、测试或工具代码放进发行目录会进入 ZIP 和内容摘要。将其放在独立构建源树，或经明确的发行 staging 只交付清单、运行时入口、声明资源和许可。宿主通过 `web/src/plugin-runtime/loader.ts` 将入口源码放入 Blob URL 并动态导入。保留清单里的导出和路径契约，禁止在运行时增加外部 chunk、相对模块导入或跨插件导入；资产沿现有声明和桥接路径访问。共享工具优先来自公开 SDK/UIKit，必要的纯工具在构建时内联，每个发布包可单独验签和执行。

为每个插件独立测试纯规则、状态转换、服务适配、生命周期及最终构建产物。Monitor 当前构建前置是 `web/` 的依赖已经安装。

```sh
(cd web && npm ci)
node plugins/<name>-src/build/bundle.mjs [--check]
python3 scripts/test_plugin_builds.py
go test ./internal/pluginpackage/... ./plugins/... ./cmd/plugin-release/... -count=1
```

`node plugins/<name>-src/build/bundle.mjs [--check]` 直接构建/校验单个插件；全量入口/字节/补丁回归走 `test_plugin_builds.py`（真实 checkout 中本套件 TMPDIR 位于仓库内，兼作构建器仓库边界守护）。

30 份子目录级 `plugins/*/AGENTS.md`（21 个官方插件目录 + 9 份独立 `*-src` 源树目录 + `example-hello`）可从[20 个官方插件目录指南](../docs/PLUGIN_AUDIT_BACKLOG.md#20-个官方插件全景)、[Monitor 源树](monitor-src/AGENTS.md)及[示例插件](example-hello/AGENTS.md)进入。各包已审计的问题、模块拆分蓝图、验收与波次见[插件审计积压](../docs/PLUGIN_AUDIT_BACKLOG.md)。官方包的 `AGENTS.md` 仅用于维护交接，纯文档改动须保持摘要和 ZIP 一致，交付归档排除这些指南。

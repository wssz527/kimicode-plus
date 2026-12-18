# KimiCode+ 项目协作与发布规范

## 项目分层架构与跨会话交接总控

六个核心与宿主层用 L0–L5 标记，独立插件包作为 L6 扩展边界单列在最后一行。层号表示维护边界。真实 Go 依赖方向以 [核心包地图](internal/AGENTS.md) 和 [架构蓝图](docs/PROJECT_LAYERING.md) 为准。

| 层 | 代码入口 | 所有权与交接面 |
| --- | --- | --- |
| L0 基础设施 | `internal/{extbridge,httpx,platform,pluginpackage,redact,security,storage,webassets}/` | HTTP 基元、平台文件与进程锁、安全基础、持久化、归档文件规则和静态资源嵌入 |
| L1 领域服务 | `internal/{cache,config,credentials,provider,quota,registry,scheduler,usage}/` | 领域状态、持久化规则与服务接口 |
| L2 原生宿主接入与跨平台桥 | `internal/{desktop,chat,updater}/` | 官方 Kimi Code 附着与会话桥、规划与历史桥接、更新执行 |
| L3 插件微内核与安全边界 | `internal/plugins/` | 清单、能力和签名校验、生命周期、动作路由、更新与隔离 |
| L4 控制面与 CLI 入口 | `internal/{server,gateway}/`、`cmd/`、`plugins/` 根级 Go 元数据 | 服务装配、HTTP、CLI 与发布入口。迁移及历史兼容包由控制面装配或保留，详见内部包地图 |
| L5 前端宿主注入层；L6 独立插件包 | L5 `web/src/host/`、`web/src/host-entry.tsx` 与其导入图；L6 `plugins/<name>/` | L5 提供宿主 UI、运行时与 SDK。L6 通过公开插件 API、清单与贡献点接入 |

### 编辑范围与发布选择

| 会话所有权 | 范围 | 禁区与发布边界 |
| --- | --- | --- |
| 核心 | 所领 `cmd/`、`internal/` 包及对应测试。核心发布与根级插件元数据由其契约所有者维护 | 禁止顺手改 `web/src/` 或 `plugins/<name>/`。CLI、Go API、安全门禁、附着与更新执行器、核心内嵌 bootstrap 的运行时变更走核心发版 |
| Host UI | 所领生产 `web/src/` 导入链、前端构建配置与测试。渲染桥变更由 `build:renderer` 重建受跟踪的 `internal/desktop/assets/renderer.js`，涉及 `provider_enhance.js` 时按 `web/AGENTS.md` 核对载荷 | 禁止顺手改 Go 接口、权限、独立插件或退役工作台。可由现有核心承载的四文件载荷走 Host UI 热更，并随下一核心版同步内嵌。需要新增 Go 契约或更换 bootstrap 时先发布兼容核心，再发布适配的 UI |
| 单个官方插件 | 所领 `plugins/<name>/` 的运行时文件、发布说明、测试及其已有源树。跨目录版本登记按 `plugins/AGENTS.md` 明确交接 | 禁止改其他插件、前端宿主和 `internal/`、`cmd/`，也禁止把局部功能写进核心。现有 API 可承载的插件改版走签名的独立热更。四个默认内嵌插件随下一核心版同步快照 |

开始跨会话工作时记录所有权、准许编辑的路径、涉及的接口、当前工作区状态和验收入口。发现跨层需求时记录调用方、兼容版本与所需接口，交给对应所有者确认。接手时先读对应 `AGENTS.md` 和真实调用链。交付时记录实际变更路径、接口和发布通道、验证输出与未决事项，并保留其他会话已有修改。隔离测试仍遵循本文件末尾的目录约定。

### 子级 `AGENTS.md` 导航

| 工作入口 | 阅读指引 |
| --- | --- |
| 核心 CLI、附着命令与发布工具 | [cmd/AGENTS.md](cmd/AGENTS.md) |
| 核心包分层、依赖与配置边界 | [internal/AGENTS.md](internal/AGENTS.md) |
| 宿主附着、KAP、会话状态与注入 | [internal/desktop/AGENTS.md](internal/desktop/AGENTS.md) |
| 插件微内核、能力、签名及隔离 | [internal/plugins/AGENTS.md](internal/plugins/AGENTS.md) |
| 生产前端构建、注入与退役工作台 | [web/AGENTS.md](web/AGENTS.md) |
| 官方插件目录、版本同步与模块化 | [plugins/AGENTS.md](plugins/AGENTS.md) |
| 单插件维护 | [20 个官方插件目录指南](docs/PLUGIN_AUDIT_BACKLOG.md#20-个官方插件全景)、[Monitor 源树](plugins/monitor-src/AGENTS.md)及 [示例插件](plugins/example-hello/AGENTS.md)等共 30 份子级 `plugins/*/AGENTS.md`（20 个官方发行目录 + 9 份独立 `*-src` 源树指南 + `example-hello`）。风险、改造及验收见[插件审计积压](docs/PLUGIN_AUDIT_BACKLOG.md) |
| 跨层依赖、拆解与兼容路线 | [docs/PROJECT_LAYERING.md](docs/PROJECT_LAYERING.md) |

## 发布新版本与自动更新契约

客户端默认按“国内 CNB 镜像优先、GitHub 兜底”的顺序通过固定下载入口检查与下载更新，不依赖限流的 GitHub 匿名 REST API（`v0.2.3` 仅默认 GitHub 清单入口，双源切换随后续版本生效）：

```text
https://cnb.cool/wssz527/kimicode-plus/-/releases/latest/download/manifest.json
https://github.com/wssz527/kimicode-plus/releases/latest/download/manifest.json
```

客户端读取 `manifest.json` 获取最新版本号、发布时间、更新说明与各平台归档名，再从同一发布源的 `download/v<version>/` 下载对应平台压缩包及 `SHA256SUMS` 验证内嵌 Ed25519 签名并核对签名摘要、SHA-256 清单和实际归档后自替换；若优先源检查或下载失败，自动回退到备用源并同样执行完整校验（实现见 `internal/updater/`）。历史未签名清单在过渡期仍可使用，也可设置 `EKD_UPDATE_REQUIRE_SIGNATURE=1` 强制验签。

### 标准发版流程（优先采用）

1. 将 `internal/server/server.go` 中的 `var Version = "<X.Y.Z>"` 更新为新版本号（语义化版本，不含 `v` 前缀）。
2. 完成下方全部验证（前端检查与构建、嵌入资产、Go 检查与测试、打包与同步测试、真实二进制验收）。
3. 提交发布改动，**并将面向用户的更新说明写入该发布 commit 的提交信息**。`.github/workflows/release.yml` 打包时会读取 `git log -1 --format=%B` 写入 `manifest.json` 的 `releaseNotes`，读取 `git log -1 --format=%cI` 写入 `publishedAt`。后续仅在 GitHub/CNB 网页编辑正文不会同步回 `manifest.json`。
4. 基于该提交打注释标签 `v<X.Y.Z>` 并推送到远端。GitHub Actions（`.github/workflows/release.yml`）构建、交叉编译并通过 `PLUGIN_SIGNING_PRIVATE_KEY` 签名核心 `manifest.json` 后，将资产上传至 GitHub 草稿。通过 `scripts/sync_cnb_release.py` 同步到 CNB 镜像后公开 GitHub Release。`CNB_TOKEN` 需要 `wssz527/kimicode-plus` 的 `repo-code` 和 `repo-release` 读写权限，默认在构建前检查。手动运行时可显式选择 `skip_cnb_mirror`，镜像会继续提供上一版本。若同标签已有草稿或正式 Release，工作流停止，先核对已有记录。

### 自动更新生效的硬性要求（缺一不可）

无论是自动发版后核验，还是特殊情况下手工创建/补传 Release，GitHub 与 CNB 镜像源必须同时满足以下条件：

- **仓库与 Release 状态**：
  - GitHub 仓库（`wssz527/kimicode-plus`）与 CNB 镜像仓库（`wssz527/kimicode-plus`）均必须保持 Public，否则匿名拉取清单和安装包会失败。
  - Tag 必须严格命名为 `v<X.Y.Z>`，且与 `manifest.json` 中每条记录的 `version`（`<X.Y.Z>`）一致。
  - 正式版必须是非草稿（non-draft）且非预发布（`prerelease: false`）。带 `-beta.1`、`-rc.1` 等预发布后缀的标签会发布为 Pre-release，不会被 `latest/download/manifest.json` 指向。
- **必须上传的 6 个核心资产**（严禁只替换单个安装包而不同步更新 `manifest.json` 和 `SHA256SUMS`；上传 CNB 时须将 `manifest.json` 放在最后上传，确保清单可见时全部归档与校验文件已就位）：
  1. `manifest.json`：由 `scripts/package.py` 生成，官方工作流使用内嵌 Ed25519 签名；所有条目 `version` 必须一致且与 tag 匹配。缺少该文件时，固定入口会返回 404，客户端会视为“尚未发布正式 Release 版本”而不会提示更新。
  2. `SHA256SUMS`：包含全部发布压缩包的 64 位小写 SHA-256 摘要，格式须匹配 `^([a-f0-9]{64}) [ *]([^/\\\s]+)$` 且无重复项。缺少或摘要不一致会拒绝安装。
  3. `enhanced-kimi-<X.Y.Z>-darwin-arm64.tar.gz`
  4. `enhanced-kimi-<X.Y.Z>-darwin-amd64.tar.gz`
  5. `enhanced-kimi-<X.Y.Z>-windows-amd64.zip`
  6. `THIRD_PARTY_NOTICES.txt`
- **归档内部要求**：每个压缩包必须小于 128 MiB，不含非法路径或符号链接，且包含对应平台的可执行文件（`enhanced-kimi-<os>-<arch>` / `.exe` 或 `enhanced-kimi` / `.exe`，二进制格式与目标系统匹配）、`LICENSE`、`THIRD_PARTY_NOTICES.txt` 与 `RUN.txt`。

### 手工打包与补传规则（仅在无法使用 GitHub Actions 时）

`scripts/crossbuild.sh` 只执行 Go 交叉编译，**不会**重新构建或嵌入前端静态资源。本地打包前必须先构建并嵌入前端（可直接先运行 `sh scripts/build.sh`），再按顺序生成发布产物：

```sh
sh scripts/build.sh
VERSION=<X.Y.Z> sh scripts/crossbuild.sh
python3 scripts/notices.py
RELEASE_REQUIRE_SIGNING=1 RELEASE_PUBLISHED_AT="<ISO8601时间>" RELEASE_NOTES="<更新说明>" python3 scripts/package.py --version <X.Y.Z>
```

运行打包前从受控的密钥管理环境提供 `RELEASE_SIGNING_PRIVATE_KEY`，对应既有官方 Ed25519 公钥。

手工在 GitHub 创建 Release 时，必须先保存为 Draft，将 `dist/release/*.tar.gz`、`dist/release/*.zip`、`dist/release/SHA256SUMS`、`dist/release/manifest.json` 与 `dist/THIRD_PARTY_NOTICES.txt` 全部上传完整后再点击 Publish；同步到 CNB 时可使用 `CNB_TOKEN=... python3 scripts/sync_cnb_release.py --tag v<X.Y.Z> ...`（该脚本会自动按“归档 → `SHA256SUMS` → `manifest.json`”顺序上传）。

## 官方插件独立在线更新与发布契约

从 `v0.2.8` 起，官方插件支持独立于主程序发版并热更新，无需重装核心或重启 Kimi Code。从 `v0.2.16` 起，核心仅轻量内嵌 4 个默认安装的基础官方插件（`kimicode-plus.monitor`、`kimicode-plus.kct`、`kimicode-plus.model-config`、`kimicode-plus.agent-config`，首次释放默认启用，卸载后经 tombstone 永不自动重装；老用户既有已装插件升级后保持原样），其余 17 个官方插件通过签名通道按需安装，全部 21 个官方插件均支持独立热更新（`plugins/catalog.go` 登记目录元数据、分类、入口提示与各版本历史摘要）：

- 核心兼容四插件（兼容旧版核心清单的 `plugins` 段）：`kimicode-plus.kct`、`kimicode-plus.monitor`、`kimicode-plus.planner`、`kimicode-plus.scheduler`
- 扩展官方插件（`extendedPlugins` 段，共 17 个）：`kimicode-plus.accounts`、`kimicode-plus.agent-config`、`kimicode-plus.browser-ext`、`kimicode-plus.cache-guard`、`kimicode-plus.model-config`、`kimicode-plus.cockpit`、`kimicode-plus.guard`、`kimicode-plus.relay`、`kimicode-plus.ledger`、`kimicode-plus.notifier`、`kimicode-plus.diagnostics`、`kimicode-plus.pet`、`kimicode-plus.pass`、`kimicode-plus.profiles`、`kimicode-plus.tweaks`、`kimicode-plus.snippets`、`kimicode-plus.worktree`

客户端采用与核心一致的“CNB 镜像优先、GitHub 兜底”双源策略，从独立的非 latest 固定通道标签 `plugins-latest` 拉取内嵌 Ed25519 签名的 `plugins-manifest.json`（同时承载官方插件与可选 `hostUi` UI 热更包，不影响主程序 `releases/latest`）：

```text
https://cnb.cool/wssz527/kimicode-plus/-/releases/download/plugins-latest/plugins-manifest.json
https://github.com/wssz527/kimicode-plus/releases/download/plugins-latest/plugins-manifest.json
```

### 独立发布官方插件流程

1. 修改 `plugins/<name>/` 下的插件代码并递增该插件 `plugin.json` 的 `version`。
2. 推送 `plugin-*` 标签（如 `plugin-kct-v1.0.5`）或在 GitHub Actions 手动运行 `Release Official Plugins`（`.github/workflows/release-plugins.yml`）。
3. 工作流使用 GitHub 仓库 Secret `PLUGIN_SIGNING_PRIVATE_KEY`（与仓库 `plugins/official_keys.go` 内置公钥配对的 Ed25519 私钥，禁止提交到仓库）执行：
   - `go run ./cmd/plugin-release package` 打包并签名生成 `*.zip` 与 `plugins-manifest.json`；
   - `go run ./cmd/plugin-release verify` 用内置公钥反向校验签名与每个压缩包的 SHA-256 及目录内容摘要；
   - 上传各版本化 `*.zip` 至 GitHub `plugins-latest`（`--latest=false`），通过 `scripts/sync_cnb_release.py --tag plugins-latest --no-prerelease --make-latest false --force-tag` 同步 CNB 后，再替换 GitHub 的 `plugins-manifest.json`。两端的清单均在各自归档上传完成后发布。
4. 客户端检查更新时校验证书公钥签名与最低核心版本（`minCoreVersion`）：官方签名通道的安装与热更新采用轻量二次确认（不再弹出权限条款墙与勾选框，确认按钮直接向核心提交授权确认；核心 API 层同意门禁与本地第三方插件的显式逐项能力审查边界保持不变）；各插件独立展示各自目录的 `RELEASE_NOTES.md`，已验签清单随插件记录持久化，v2 高权限插件更新及重启后均保持官方签名校验有效。

## 日常开发与验证

- 隔离验收必须使用 `work/` 下的独立 `--data-dir`、`--host-profile` 与 `--kimi-home`，避免触碰日常配置；中间产物放入 `work/`，不纳入 git 提交。
- 发布前标准检查命令：

```sh
(cd web && npm run typecheck && npm test && npm run build:renderer && npm run build:host && npm run build:sdk)
sh scripts/build.sh
go vet ./cmd/... ./internal/... ./plugins/...
go test ./cmd/... ./internal/... ./plugins/... -count=1
python3 scripts/test_package.py
python3 scripts/test_sync_cnb_release.py
python3 scripts/acceptance.py --binary ./dist/enhanced-kimi
```

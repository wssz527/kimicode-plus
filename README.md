# KimiCode+ (Enhanced Kimi Desktop)

独立的 Kimi Code Desktop 模块化增强套件（非官方，不修改官方程序安装包）。Go 承担业务、受保护的本机 Loopback HTTP、加密凭据/账号库与纯 Go SQLite，React 静态界面通过 `go:embed` 内嵌发布为单一可执行文件；原生模式直接复用官方客户端已有的 Electron/Chromium，无需额外安装 Node.js 或独立浏览器运行时。

## 核心能力

- **跨版本契约注入（macOS & Windows）**：不再按官方版本号白名单拦截，改为基于进程签名、Electron 调试熔丝与 11 项 DOM/API 运行时契约探针按功能点放行。在 `internal/desktop/cdp.go` 的 `SupportedHosts` 里登记过的版本（当前已包含至 `1.5.1`）显示已验证状态，未来尚未登记的新版本在安全门槛与探针通过时照常运行，并在「状态与诊断」标注"该版本未经人工验证，契约检测通过"；若官方后续改版影响单个注入点，仅停用或回落该功能，不影响其余能力。
  - **macOS**：开启自动接入后，由 `LaunchAgent` 在登录时启动增强核心，并接入正常打开的 Kimi Code。
  - **Windows**：开启自动接入后，由登录任务启动增强核心，并在同一桌面会话接入运行中的 Kimi Code。兼容接入可从 `enhanced-kimi launch` 打开客户端。
- **多账号一键切换（不重启、不断会话）**：在官方「账户」设置页顶部与左下角账号菜单中直接保存与切换多个 Kimi Code 订阅账号。凭证经 PBKDF2-SHA256 + AES-256-GCM 加密保存在独立账号库中，密钥交由系统钥匙串保管（macOS Keychain / Windows DPAPI），启动时免密自动解锁，无需每次输入主口令；旧版主口令库仍可打开，输入一次口令后继续使用。切换时先备份再原子写入官方凭证文件，失败自动回滚，忙态会话支持排队等待完成后切换。
- **缓存观测与空闲保活**：查看本机缓存命中、会话空闲时长与实际用量；支持统一对空闲会话保活（发送极短探针提示并经官方 `:undo` 撤回该轮，基于模型实测缓存保留分桶自动调度，受单轮最多 2 次、累计 40 万等价 Token 预算与连续未命中熔断护栏保护，保活期间禁压缩，支持单会话在「会话信息」覆盖）、空闲压缩与额度恢复。
- **Kimi Code 原生配置增强与设置归位**：所有增强设置归位到官方对应标签页，不再维护平行配置页——
  - 官方「模型供应商」页：每个模型行提供同排「能力与限制」行内抽屉，可视化配置图片输入、视频输入、工具调用、思考模式与思考强度（`low / medium / high / xhigh / max`），支持上下文窗口与最大输出长度解耦及快捷档位、单模型目录建议填入、一键「按目录补全」批量回填 `models.dev` 真实能力与长度限制、原地批量能力模板配置，以及保护目录导入后的扩展字段不被随后的官方覆盖提交丢失。
  - 官方「智能体与会话」页：配置权限规则与危险命令护栏、子代理模型池、子代理时限与单轮步数上限。
  - 官方「实验室」页：提供实验性「会话并排」与「规划」实验开关，规划项同时提供插件更新入口。
  - 官方「缓存与用量」标签页：缓存命中、会话空闲时长、保活与压缩策略、实际用量与最近执行记录。
  - 官方「插件 → KimiCode+」分段：本地增强插件的安装、启停、能力授权与配置入口。
  - 官方设置内新增「KimiCode+」标签页：集中展示「状态与诊断」与功能归位索引；若官方页探针失效，对应内容自动回落至本页。
- **全面插件化的官方扩展矩阵（核心零内嵌，20 个官方插件按需安装）**：瘦核心本身不预装业务插件，首次运行保持零注入；所有官方功能以独立插件形式托管在签名 `plugins-latest` 通道，具备独立能力门禁、故障隔离、在线热更新与许可证查看入口——
  - **基础配置与运营插件（8 个）**：**定时任务（Scheduler）**、**Monitor**（基于 [bfjnbvf/kimi-code-monitor](https://github.com/bfjnbvf/kimi-code-monitor) MIT 适配）、**规划（Planner）**、**思考内容翻译（KCT）**（适配自 [wssz527/kimi-cot-translate](https://github.com/wssz527/kimi-cot-translate) MIT）、**多账号管理（Accounts，支持 429 撞限接力）**、**缓存观测与保活（Cache Guard）**、**模型能力配置（Model Config）**、**智能体与权限规则（Agent Config）**。
  - **差异化提效与安全插件（12 个）**：**Agent 驾驶舱 + 置顶迷你监视条（Cockpit）**、**会话护栏与失控熔断看门狗（Guard）**、**条件式多步工作流接力（Relay）**、**验收账本（Ledger，沙箱）**、**Webhook 外推与自定义提示音（Notifier）**、**MCP 诊断与工具失败归因（Diagnostics，沙箱）**、**独立桌面宠物（Pet，兼容 Codex 9/11 行图集）**、**会话级限时通行证（Pass）**、**工作区配置预设（Profiles）**、**极简外观微调（Tweaks）**、**会话摘录与脱敏分享（Snippets）**、**只读 Worktree 管家与文件冲突预警（Worktree，沙箱）**。
  - **三轨独立签名热更新**：核心二进制（`v<X.Y.Z>`）、宿主 UI 资源包（`hostUi`）与 20 个官方插件（`plugins-latest`）三条轨道解耦；清单 `plugins-manifest.json` 内嵌 Ed25519 签名，客户端以内置公钥验签后才核对版本、最低核心版本（`minCoreVersion`）与能力差异；能力未扩权可一键热更新，新增能力需再次确认，已验签清单随插件记录持久化。
- **第三方增强插件与面板沙箱隔离**：`apiVersion: 2` 全面开放左侧栏导航、主聊天区整页/分栏、右侧面板、独立弹出窗、置顶迷你监视条（`ui:hud`）、悬浮层（`ui:floating`）、输入区工具栏（`ui:composer-toolbar`）与隔离网页视图，并提供 `storage:blob` 文件配额存储、`workspace:read` 只读 Git/Worktree 检视、`mcp:probe` 等受控接口。面板插件可选声明 `"executionMode": "sandbox"`，在 `sandbox="allow-scripts"` 的隔离 iframe 中运行并通过 `MessageChannel` 桥接调用核心能力，避免第三方异常污染官方页面 DOM。平台限制与开发指南见[增强插件开发文档](docs/PLUGINS.md)。
- **国内镜像优先的自更新**。在「KimiCode+ → 状态与诊断」或顶栏更新胶囊检查新版、查看更新说明并下载与版本和平台匹配的安装包。客户端先读 CNB 国内镜像（`https://cnb.cool/wssz527/kimicode-plus/-/releases/latest/download/manifest.json`），失败再回退 GitHub Releases 的同名入口；两者都只取 `manifest.json` 描述的归档名，并从同一源 `download/v<版本>/` 下载压缩包与 `SHA256SUMS` 完成 SHA-256 校验。不依赖有匿名限流的 GitHub REST API。核心在新版通过健康检查后才确认成功，启动失败会尝试恢复旧核心，诊断页显示结果。

下载与版本说明见 [GitHub Releases](https://github.com/wssz527/kimicode-plus/releases)，国内可从 [CNB 镜像](https://cnb.cool/wssz527/kimicode-plus/-/releases) 读取同一发布内容。验证记录与已知边界见 [docs/VALIDATION.md](docs/VALIDATION.md)。

## 第三方增强插件：安装与开发

### 如何安装第三方插件

1. 打开 Kimi Code 设置 → 官方「插件」页的 **KimiCode+** 分段 → 点击 **安装本地增强插件**。
2. 点击 **选择文件夹** 或 **选择 .zip 包**（也可直接粘贴本地路径），点击 **检查增强插件包**。
3. 核对插件信息、上游来源（如有）与申请的能力列表，按需勾选授权；若包含高权限能力，需勾选风险确认框后完成安装。
4. 新安装的插件默认处于停用状态，确认无误后点击 **启用增强插件** 即可生效，详情页可随时查看该插件自带的 `LICENSE`、`NOTICE` 与活动记录。

### 最小插件结构与开放挂载点

```text
my-plugin/
  plugin.json      # 必填：id（发布者.名称）、version、apiVersion（1 或 2）、hostVersions、entry、capabilities
  renderer.js      # 必填：ES module，导出 activate(ctx)
  settings.js      # 可选：ES module，导出 renderSettings(ctx, element)
  assets/          # 可选：插件私有静态资源
  LICENSE          # 必填：开源或使用许可文件
  NOTICE           # 可选：上游来源与版权说明（详情页可直接展开查看）
```

Windows 支持本地 ZIP 和文件夹安装、插件命令、右侧标签和会话信息入口。开启自动接入后，照常打开官方 Kimi Code 即可接入 Electron 主进程，使用独立网页视图、插件弹出窗和官方右侧「+」浮层。兼容模式下，安装预览会列出受限能力和重开入口。

可复制 [plugins/example-hello/](plugins/example-hello/) 开始开发。能力清单和挂载示例见 [增强插件开发文档](docs/PLUGINS.md)。

## 快速开始

### 构建单文件二进制

构建需要 Go 1.26+、Node.js 24+、npm 与 Python 3。SQLite 构建使用纯 Go，设置 `CGO_ENABLED=0`。

```bash
sh scripts/build.sh        # 构建前端并生成本机 dist/enhanced-kimi
sh scripts/crossbuild.sh   # 交叉编译 macOS Apple Silicon / Intel 和 Windows x64 发布产物
```

### macOS 接入官方客户端

如果 macOS 首次拦截从 GitHub Releases 下载的核心，先核对压缩包与该版本 `SHA256SUMS` 中的摘要。尝试运行后，前往「系统设置 → 隐私与安全性」，点击「仍要打开」并确认，再运行下方命令。只为你已核实来源的文件授权。 [Apple 支持](https://support.apple.com/zh-cn/102445)

```bash
# 1. 启动增强核心（接入日常客户端需显式 --allow-daily-instance）
./dist/enhanced-kimi --allow-daily-instance

# 2. 使用 runtime.json 中的 url 与 pairingToken 执行单次接入
./dist/enhanced-kimi attach \
  --data-dir "$HOME/Library/Application Support/EnhancedKimiDesktop" \
  --kimi-home "$HOME/.kimi-code" \
  --allow-daily-instance \
  --core-url "<runtime.url>" \
  --pairing-token "<runtime.pairingToken>"
```

在 KimiCode+「状态与诊断」开启「随 Kimi Code 启动自动接入」后，产品会把核心复制到增强数据目录，并在 `~/Applications/KimiCode+.app` 创建手动启动入口；登录项和自更新使用这份副本，之后可移动或清理下载的原文件。关闭自动接入仅停用下次开机自启，当前运行中的核心会平滑接管保持连接，重启电脑后也可随时从聚焦搜索或访达打开 `KimiCode+.app` 重新启动并接入。

### Windows 接入官方客户端

```powershell
# 启动或复用增强核心并自动拉起/接入官方 Kimi Code
.\dist\enhanced-kimi-windows-amd64.exe launch --allow-daily-instance
```

首次接入后，在 KimiCode+「状态与诊断」开启「随 Kimi Code 启动自动接入」。之后登录 Windows 时会启动增强核心，从开始菜单、桌面或任务栏照常打开 Kimi Code 即可。若增强未接入，打开增强数据目录 `runtime.json` 中的配对地址，在独立管理页的「设置 → Kimi Code 接入」查看状态。兼容模式也可从增强插件页点击「立即重新打开」。

### 隔离测试与验证命令

接入隔离官方宿主时请始终使用独立 `--data-dir`、`--host-profile` 与 `--kimi-home`，避免触碰日常配置：

```bash
./dist/enhanced-kimi \
  --data-dir /absolute/path/to/ekd-data \
  --host-profile /absolute/path/to/isolated-profile \
  --kimi-home /absolute/path/to/isolated-kimi-home
```

标准测试与构建命令：

```bash
go test ./cmd/... ./internal/... ./plugins/... -count=1
go vet ./cmd/... ./internal/... ./plugins/...
(cd web && npm run typecheck && npm test && npm run build:renderer && npm run build:host && npm run build:sdk)
python3 scripts/test_package.py
python3 scripts/test_sync_cnb_release.py
python3 scripts/acceptance.py --binary ./dist/enhanced-kimi
```

开发模式：

```bash
go run ./cmd/enhanced-kimi --data-dir ./work/development --port 43125
(cd web && npm run dev)
```

## 目录

| 路径 | 责任 |
|---|---|
| `cmd/enhanced-kimi` | 启动、数据目录锁、信号退出、运行凭据 |
| `internal/server`、`security`、`config` | 模块接线、访问控制、安全模式、设置 |
| `internal/storage` | SQLite、迁移、事务 |
| `internal/registry`、`usage` | 模型、版本变更、公共目录、独立用量账本 |
| `internal/provider`、`chat` | Go 供应商协议、账号与显式只读导入、独立聊天与请求状态 |
| `internal/gateway` | 本机令牌、模型路由、OpenAI/Kimi 流式与工具回环、网关用量归因 |
| `internal/credentials` | 系统钥匙串托管密钥的加密凭据库（macOS Keychain / Windows DPAPI） |
| `internal/bridge` | 旧版任务、附件、Outbox 与 Mock transport |
| `internal/desktop` | KAP 会话/事件、供应商模型能力读写、规划接入、原生运行时 RPC、自动化调度与回执、余额聚合服务 |
| `internal/quota` | Kimi Code 订阅与加油包额度、DeepSeek / Moonshot / BigModel / 本机 Magpie 余额读取与身份级回退 |
| `internal/scheduler` | 持久化定时任务调度引擎、错过补跑/跳过判定、单任务互斥与运行记录 |
| `internal/workspace`、`internal/browserstore` | 本地会话引用、Worktree 与压缩策略；隔离加密浏览器数据与迁移预览 |
| `internal/plugins`、`plugins` | 可信 Go 插件能力门禁、安装期摘要固化、开源声明读取；核心零内嵌，官方插件经签名目录按需安装 |
| `internal/updater` | CNB 镜像优先、GitHub 兜底的双源检查、SHA-256 校验、跨平台安全自替换与重启 |
| `adapters` | 浏览器兼容 TypeScript 适配契约与夹具 |
| `web/src/host-entry.tsx` | 独立管理页与原生 surface 的可装配 ES 模块 |
| `internal/desktop/assets` | 宿主入口、面板/设置窗口、WebContentsView 与正式本地 RPC |
| `web`、`internal/webassets` | React 源码与 Go 内嵌资源 |
| `scripts`、`.github/workflows` | 构建、打包、验收、测量、CI 与自动发布 Release |

## 开源协议、上游声明与致谢

本项目以 [MIT License](LICENSE) 开源。每个平台的发布包都附带项目的 `LICENSE` 和依赖及上游声明 `THIRD_PARTY_NOTICES.txt`。在「KimiCode+ → 状态与诊断 → 开源许可」可查看第三方声明，在增强插件详情页可查看对应插件的 `LICENSE` 和 `NOTICE`。

### 上游适配说明

- **Monitor 增强插件（`kimicode-plus.monitor`）**：界面结构、样式、交互与中文文案基于开源项目 [bfjnbvf/kimi-code-monitor](https://github.com/bfjnbvf/kimi-code-monitor)（commit `1d529f0b424a708971cfac097238df444f3b5beb`，MIT License）二次适配，**感谢原作者十叶**。Rive 运行时与 `kimi_avatar_web-PnsTWI-X.riv` 沿用上游分发方式；余额数据层与核心通信接口为 KimiCode+ 独立实现（源码见 `internal/quota/`）。完整版权与说明见 [plugins/monitor/LICENSE](plugins/monitor/LICENSE) 与 [plugins/monitor/NOTICE](plugins/monitor/NOTICE)。如遇到本适配版的问题，请在本仓库提交 Issue。
- **思考内容翻译插件（KCT，`kimicode-plus.kct`）**：适配自独立版仓库 [wssz527/kimi-cot-translate](https://github.com/wssz527/kimi-cot-translate)（MIT License），将原有独立注入形态迁移为 KimiCode+ 插件运行时实现。完整说明见 [plugins/kct/LICENSE](plugins/kct/LICENSE) 与 [plugins/kct/NOTICE.md](plugins/kct/NOTICE.md)。

### 非官方与商标声明

KimiCode+ 是非官方社区开源工具，与 Moonshot AI / Kimi 无隶属、赞助或背书关系，不修改官方程序安装包。`Kimi`、`Kimi Code` 及 Monitor 中沿用的官方 Rive 蓝球形象均归其各自权利人所有，此处仅用于说明互操作与界面适配对象。

---

[插件开发文档](docs/PLUGINS.md) · [API 契约](docs/API_CONTRACT.md) · [架构](docs/ARCHITECTURE.md) · [验证结果与修复记录](docs/VALIDATION.md) · [原生接入门槛](docs/NATIVE_INTEGRATION.md)

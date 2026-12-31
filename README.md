<div align="center">

# KimiCode+

**在 Kimi Code 桌面端查看额度、规划任务，让不同模型接力完成开发和审查。**

macOS 与 Windows · 4 个预装插件 · 18 个按需插件 · 支持独立更新

[![Latest Release](https://img.shields.io/github/v/release/wssz527/kimicode-plus?label=Release&color=1a88ff)](https://github.com/wssz527/kimicode-plus/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-2f3640)](#30-秒上手)
[![License: MIT](https://img.shields.io/github/license/wssz527/kimicode-plus?color=2ea043)](LICENSE)
[![CNB 国内镜像](https://img.shields.io/badge/%E5%9B%BD%E5%86%85%E9%95%9C%E5%83%8F-CNB%20%E7%9B%B4%E8%BF%9E-00a870)](https://cnb.cool/wssz527/kimicode-plus/-/releases)

[国内下载](https://cnb.cool/wssz527/kimicode-plus/-/releases) · [GitHub 下载](https://github.com/wssz527/kimicode-plus/releases/latest) · [30 秒上手](#30-秒上手) · [入口与截图](#效果预览) · [功能一览](#功能一览) · [安全与更新](#安全隐私与更新) · [插件开发](#开发者与源码构建)

</div>

KimiCode+ 是社区维护的开源增强工具。它通过一个本地程序接入 Kimi Code Desktop，把常用功能放进侧栏、输入框和设置页，保留官方安装包原样。

## 最近更新

[核心 v0.2.39](https://github.com/wssz527/kimicode-plus/releases/tag/v0.2.39) 适配了 Kimi Code 1.9。打开「扩展 → 已安装 → 插件」管理 KimiCode+，或切换到「增强插件」搜索和管理插件。

| 想做什么 | 从哪里开始 |
|---|---|
| 看清工具返回的图片 | **图片侧边预览** 改为预装。**子代理与权限** 改为按需安装，已安装的用户可以继续使用。 |
| 在 Windows 上开启落雪 | **外观与皮肤 2.1.1** 修复毛玻璃状态误隐藏粒子的问题。输入框雪花更清晰，氛围雪的密度随强度变化。 |
| 规划和审查多想一步，日常实现用较低档位 | **任务接力 1.0.9** 的「执行预览」能给每个阶段单独选思考程度。同一模型也能分开设置，保存模板后可复用。 |
| 先整理方案，再决定怎么执行 | **方案规划 1.0.16** 在「本地规划」的模型旁选择思考程度。网页摘要和最终交接各用自己的设置。 |
| 离开一会儿，回来继续长对话 | **缓存保活与续跑 1.0.10** 对官方 K3.2 Flash 使用临时副本。保活会消耗额度，原会话的缓存命中看下一次提问的读数。[查看工作方式](#缓存保活与续跑) |
| 看剩余额度和最近一步的速度 | **Monitor 1.1.12** 适配上游 v4.0.2。侧栏按套餐显示月额或周额，耗时可切换首 Token 延迟和上轮总耗时。 |

思考程度的选项取决于所选模型，留空沿用模型默认。显式选择后，会话先确认配置再发送第一条请求。确认失败时保留当前阶段或规划草稿。

## 效果预览

| 要找的功能 | 保留「设置 → 插件」的客户端 | Kimi Code 1.9 |
|---|---|---|
| 核心状态、会话并排和更新 | 设置 → KimiCode+ | 扩展 → 已安装 → 插件 → KimiCode+ |
| 安装、启停和更新增强插件 | 设置 → 插件 → KimiCode+ | 扩展 → 增强插件 |

下图来自 Kimi Code 1.9.0。使用旧版布局可查看[设置中的插件目录](docs/images/plugin-catalog.png)。

**管理增强插件** · 搜索名称，或按安装状态和分类筛选。点击插件名称查看详情，右侧按钮可直接安装或切换开关。

![增强插件页按已安装和未安装分组，顶部提供搜索、筛选、检查更新和本地安装](docs/images/extensions-catalog.png)

<details>
<summary>查看 KimiCode+ 核心设置入口</summary>

在「扩展 → 已安装」选择「插件」，点 KimiCode+ 这一行进入设置。

![已安装的插件列表中显示 KimiCode+ 版本和设置入口](docs/images/extensions-installed.png)

</details>

<details>
<summary>查看安装确认和任务总览悬浮窗</summary>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/plugin-install-modal.png" alt="多账号切换插件的安装确认窗口" width="100%" />
      <br />
      <sub><strong>安装前</strong> 可查看插件用途、签名和安装后的入口。</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/cockpit-hud.png" alt="任务总览置顶悬浮小窗" width="100%" />
      <br />
      <sub><strong>任务总览</strong> 可在悬浮窗中查看进度、处理审批或打开对话。</sub>
    </td>
  </tr>
</table>
</details>

---

## 30 秒上手

### 下载对应平台的压缩包

先安装官方 Kimi Code Desktop，再从 [CNB 国内镜像](https://cnb.cool/wssz527/kimicode-plus/-/releases) 或 [GitHub Releases](https://github.com/wssz527/kimicode-plus/releases/latest) 下载核心。选择版本号以 `v` 开头的正式版，`plugins-latest` 供客户端更新插件和界面使用。

| 平台 | 压缩包文件名 |
|---|---|
| macOS Apple Silicon | `enhanced-kimi-<版本>-darwin-arm64.tar.gz` |
| macOS Intel | `enhanced-kimi-<版本>-darwin-amd64.tar.gz` |
| Windows x64 | `enhanced-kimi-<版本>-windows-amd64.zip` |

解压到可写目录。运行发行包无需安装 Go、Node.js 或 Python。

### 首次接入

#### macOS

先打开 Kimi Code，再在解压目录打开终端。Apple Silicon 机型运行以下命令，Intel 机型把两处 `arm64` 换为 `amd64`。

```bash
chmod +x ./enhanced-kimi-darwin-arm64
./enhanced-kimi-darwin-arm64 --allow-daily-instance
```

若 macOS 提示无法验证开发者，请先对照同版本 `SHA256SUMS` 核对压缩包摘要，再按 [Apple 官方步骤](https://support.apple.com/zh-cn/102445) 在「系统设置 → 隐私与安全性」中允许打开。首次接入时保持终端运行。

#### Windows

在解压目录打开 PowerShell。启动器会启动或复用增强核心，并打开或接入 Kimi Code。

```powershell
.\enhanced-kimi-windows-amd64.exe launch --allow-daily-instance
```

如果启动器找不到客户端，用 `--kimi-exe` 指定实际安装路径。启动器会记住校验通过的路径。

```powershell
.\enhanced-kimi-windows-amd64.exe launch --allow-daily-instance --kimi-exe "D:\Apps\Kimi Code\Kimi Code.exe"
```

### 确认接入

首次接入后，左侧栏底部会出现 Monitor 额度看板。按[入口对照表](#效果预览)打开 KimiCode+，在「状态与诊断」查看核心版本及连接状态。要在登录后自动接入，请开启「随 Kimi Code 启动自动接入」。

如果升级到 Kimi Code 1.9 后侧栏仍在、设置入口却消失，请先[下载新版核心](https://github.com/wssz527/kimicode-plus/releases/latest)，按上面的步骤重新接入，再到「扩展」中查看。若问题依旧，请在[反馈区](https://github.com/wssz527/kimicode-plus/issues)附上操作系统、Kimi Code 和 KimiCode+ 的版本。终端启动信息中包含配对凭据，分享截图前请遮盖。

---

## 功能一览

**会话并排** 在 KimiCode+ 设置的「功能入口」中开启。通过顶栏「会话信息」或任务总览并排查看最多 3 个对话。关闭窗格会保留会话。

### 预装插件

首次接入自动启用 4 个插件。图片侧边预览通过 `sessions:media` 读取会话中的工具图片。升级时，未安装过图片侧边预览的用户也会默认启用它。你可以在「增强插件」中停用或卸载，后续更新会保留你的选择。卸载预装插件后，可从同一页面离线恢复，恢复后保持停用。

| 插件 | 可以做什么 | 入口 |
|---|---|---|
| **Monitor** | 查看 5 小时、每周或本月额度、每日用量、生成速度和外部余额 | 左侧栏底部 |
| **思考翻译** | 将英文思考过程翻成中文，保留代码和链接，支持切回原文 | 回复中的「思考过程」 |
| **模型能力配置** | 查看模型默认档位，设置思考模式、支持档位和输出上限，批量补全模型能力 | 设置 → 模型供应商 → 高级 |
| **图片侧边预览** | 查看工具结果中的图片，支持翻页、复制和保存 | 工具行或折叠组右侧 |

### 按需安装的 18 个插件

打开[插件目录](#效果预览)，在「未安装插件」中点「安装」，核对用途和安装后的入口再确认。

| 插件 | 可以做什么 | 入口 |
|---|---|---|
| **任务接力** | 按顺序执行规划、开发和审查，复用阶段模板。也可将当前工作交给新会话 | 左侧栏「任务接力」或右侧「交给新会话」 |
| **方案规划** | 从网页或本地项目整理需求，编辑后交给对话执行，或导出 Markdown | 右侧面板「方案规划」 |
| **任务总览** | 用悬浮窗查看多个会话的进度、审批和异常，跳回对应对话 | 左侧栏「任务总览」 |
| **定时任务** | 定时向项目发送任务，选择错过时补跑或跳过 | 左侧栏「定时任务」 |
| **消息推送与提示音** | 完成、报错或等待审批时播放提示音，或通过飞书、钉钉、Webhook 通知 | 右侧面板「消息推送」 |
| **缓存保活与续跑** | 给指定会话限时保活、临期压缩，遇到限流后按设置续跑 | 右侧面板「缓存保活」 |
| **多账号切换** | 查看多个账号的可用额度，切换账号或接力限流任务 | 设置 → 账户或头像菜单 |
| **项目配置方案** | 按项目保存模型、权限与运行上限，预览差异后应用 | 右侧面板「项目配置方案」 |
| **浏览器扩展桥接** | 在 Chrome 或 Edge 的 Kimi 扩展中使用本机配置的模型。与 KimiWork+ 共用时可选择接管方 | 设置 → 通用或扩展插件 |
| **提示词与收藏** | 插入常用提示词，收藏回答，打码后导出分享图 | 输入框工具栏「提示词」 |
| **临时免确认** | 在当前会话和目录限时放行选定的只读操作，测试和构建仍需确认 | 输入框工具栏「免确认」 |
| **子代理与权限** | 设置子代理超时、单轮步数上限和危险命令拦截规则 | 设置 → 智能体与会话 |
| **外观与皮肤** | 从壁纸取色、对比两套皮肤，调整字体和阅读宽度，导入或导出皮肤 | 右侧面板「外观与皮肤」 |
| **桌面宠物** | 导入像素形象，在有待审批任务时显示提醒 | 窗口右下角或右侧面板 |
| **防卡死提醒** | 发现连续报错、长时间无进展或缓存命中下滑的会话 | 右侧面板「防卡死提醒」 |
| **实测核对** | 查看实际执行的构建、测试命令和结果，导出报告 | 右侧面板「实测核对」 |
| **分支冲突提醒** | 检查不同 Git 工作树中可能相互覆盖的文件 | 右侧面板「分支冲突」 |
| **MCP 与报错排查** | 检查 MCP 服务能否连接，追溯重复报错的起因 | 右侧面板「报错排查」 |

## 核心机制：缓存保活与多账号直切如何运作

### 缓存保活与续跑

在「缓存保活」中选择 1–8 小时，开启单次保活。经常使用的会话可以「标记常驻」，再开启全局自动保活。全局开关只作用于已标记的会话。

**保活会发送模型请求并消耗额度。** 核心在会话空闲时检查缓存状态、剩余额度和钱包授权。到达暂停线、状态无法核实或任务正等待限流恢复时，会暂停保活。启用临期压缩后，只在缓存仍有效且满足压缩条件时执行。

| 模型 | 保活请求发到哪里 | 如何判断效果 |
|---|---|---|
| 已确认来自官方的 K3.2 Flash | 核心创建临时副本并归档，在副本里发送短请求。确认完成、归属和空闲状态后清理副本，原会话里不会追加保活消息 | 「效果与记录」单列副本命中。回到原会话提问后，看这次请求实际读取了多少缓存 |
| 其他支持直接保活的模型 | 在原会话发送短消息，界面自动折叠保活记录 | 查看对应会话的请求记录和缓存读取量 |

例如，副本命中只能说明那次后台请求读到了缓存。回来继续工作时，如果修改了模型或上下文，原会话下一次请求的读数可能不同。

### 多账号切换与限流接力

- **手动切号**时，核心先检查账号额度和会话状态。有任务运行或等待审批时，默认排队等空闲。需要立即切换时会再次确认。
- **遇到 `429` 限流**时，可等待额度恢复后续跑，或确认使用可用的备用账号。接力仅针对当前失败回合，续跑优先于保活。
- **切换账号**会清理原账号的保活授权和临时免确认通行证。

## 安全、隐私与更新

核心、界面包和插件各有自己的版本。更新优先从 CNB 下载，失败时尝试 GitHub。官方更新使用 Ed25519 签名和 SHA-256 摘要校验。

| 要更新的部分 | 操作 |
|---|---|
| 增强核心 | KimiCode+ → 状态与诊断 → 版本更新 → 检查更新 |
| 界面热更新包 | KimiCode+ → 状态与诊断 → 高级与排查 → 检查界面包。应用后按提示重新接入或刷新窗口 |
| 已安装的插件 | 插件目录 → 检查更新，也可以从聊天顶栏的更新提示进入 |

聊天顶栏的「新功能」按条记录已读状态。计数只包含本次更新的未读项，之前的提示可在「往期未读」中展开。

- 多账号凭据保存在本机加密库中，密钥由 macOS 钥匙串或 Windows DPAPI 保护。
- 第三方插件从本地文件夹或 `.zip` 安装。安装前逐项核对能力和权限，高权限操作需再次确认。[查看插件开发文档](docs/PLUGINS.md)

---

## 开发者与源码构建

<details>
<summary><strong>从源码编译、隔离测试与开发模式</strong>（Go 1.26+ / Node.js 24+ / Python 3）</summary>

SQLite 采用纯 Go 实现（`CGO_ENABLED=0`），前端构建后经 `go:embed` 内嵌进单一二进制文件。

```bash
# 构建前端并生成本机 dist/enhanced-kimi
sh scripts/build.sh

# 交叉编译 macOS (arm64 / amd64) 与 Windows (amd64) 发布产物
sh scripts/crossbuild.sh
```

隔离测试接入官方客户端时，请始终使用独立 `--data-dir`、`--host-profile` 与 `--kimi-home`，避免影响日常配置：

```bash
./dist/enhanced-kimi \
  --data-dir /absolute/path/to/ekd-data \
  --host-profile /absolute/path/to/isolated-profile \
  --kimi-home /absolute/path/to/isolated-kimi-home
```

标准验证与开发模式命令：

```bash
# 全量单测、静态检查与前端构建
go test ./cmd/... ./internal/... ./plugins/... -count=1
go vet ./cmd/... ./internal/... ./plugins/...
(cd web && npm run typecheck && npm test && npm run build:renderer && npm run build:host && npm run build:sdk)
python3 scripts/test_package.py
python3 scripts/test_sync_cnb_release.py
python3 scripts/acceptance.py --binary ./dist/enhanced-kimi

# 本地开发模式
go run ./cmd/enhanced-kimi --data-dir ./work/development --port 43125
```

</details>

<details>
<summary><strong>安装与开发第三方增强插件</strong>（<code>apiVersion: 2</code> 完整挂载点与沙箱支持）</summary>

### 安装本地第三方插件
1. 打开[增强插件目录](#效果预览)，点击右上角的「本地安装」。
2. 选择插件文件夹或 `.zip` 压缩包并点击 **检查增强插件包**。
3. 核对插件信息、上游声明与申请的能力列表，按需勾选授权后完成安装；安装后默认停用，确认无误再手动开启。

### 最小插件目录结构

```text
my-plugin/
  plugin.json      # 必填：id（发布者.名称）、version、apiVersion（1 或 2）、hostVersions、entry、capabilities
  renderer.js      # 必填：ES module，导出 activate(ctx)
  settings.js      # 可选：ES module，导出 renderSettings(ctx, element)
  assets/          # 可选：插件私有静态资源
  LICENSE          # 必填：开源或使用许可文件
  NOTICE           # 可选：上游来源与版权说明（详情页可直接查看）
```

可直接复制 [plugins/example-hello/](plugins/example-hello/) 作为脚手架，完整能力清单、挂载点（侧栏、主聊天区、右侧面板、悬浮小窗、输入栏、沙箱 iframe 等）与平台说明见 [增强插件开发文档](docs/PLUGINS.md)。

</details>

<details>
<summary><strong>仓库目录结构</strong></summary>

| 路径 | 职责 |
|---|---|
| `cmd/enhanced-kimi` | 主程序启动、数据目录锁、信号退出、运行凭据与 Windows 启动器 |
| `cmd/plugin-release` | 官方插件打包、Ed25519 签名与清单校验工具 |
| `internal/server`、`security`、`config` | 模块接线、Loopback 访问控制、安全模式与配置 |
| `internal/storage` | 纯 Go SQLite、迁移与事务 |
| `internal/registry`、`usage` | 模型注册、公共目录、独立用量账本 |
| `internal/provider`、`chat`、`gateway` | 供应商协议、本机令牌路由与网关用量归因 |
| `internal/credentials` | 系统钥匙串托管密钥的加密凭据库（macOS Keychain / Windows DPAPI） |
| `internal/desktop` | KAP 会话与事件、供应商能力读写、原生运行时 RPC、自动化调度与接入 |
| `internal/quota` | Kimi Code 订阅与加油包额度、DeepSeek / Moonshot / BigModel 等外部余额读取 |
| `internal/scheduler` | 持久化定时任务调度引擎、错过补跑/跳过判定与运行记录 |
| `internal/workspace`、`browserstore` | 本地会话、Git Worktree 检视、压缩策略与隔离浏览器数据 |
| `internal/plugins`、`plugins` | 插件能力门禁、签名验签、官方预装与按需插件源码 |
| `internal/updater` | CNB 镜像优先、GitHub 兜底的双源检查、Ed25519/SHA-256 校验与自替换 |
| `web`、`internal/webassets` | React + TypeScript 前端界面、宿主注入资源与 Go 内嵌资产 |
| `scripts`、`.github/workflows` | 构建、交叉编译、打包、验收、CI 与双源自动发布工作流 |

</details>

### 相关文档

[插件开发文档](docs/PLUGINS.md) · [API 契约](docs/API_CONTRACT.md) · [系统架构](docs/ARCHITECTURE.md) · [原生接入门槛](docs/NATIVE_INTEGRATION.md) · [验证结果与修复记录](docs/VALIDATION.md)

---

## 开源协议、上游致谢与声明

本项目以 [MIT License](LICENSE) 开源。各平台发布压缩包均附带 `LICENSE` 与第三方声明 `THIRD_PARTY_NOTICES.txt`。在 KimiCode+ 的「状态与诊断 → 高级与排查 → 开源许可」及各插件详情页可查看对应声明。

### 上游适配致谢

- **Monitor 增强插件（`kimicode-plus.monitor`）**：界面结构、样式、交互与中文文案基于开源项目 [bfjnbvf/kimi-code-monitor](https://github.com/bfjnbvf/kimi-code-monitor)（[v4.0.2](https://github.com/bfjnbvf/kimi-code-monitor/commit/2e255b42421f5ceaf83afe11e8f1cfd26647587f)，MIT License）二次适配，**感谢原作者十叶**。Rive 运行时与 `kimi_avatar_web-PnsTWI-X.riv` 沿用上游分发方式；余额数据层与核心通信接口为 KimiCode+ 独立实现（见 `internal/quota/`）。完整声明见 [plugins/monitor/LICENSE](plugins/monitor/LICENSE) 与 [plugins/monitor/NOTICE](plugins/monitor/NOTICE)。如遇到本适配版问题，请在本仓库提交 Issue。
- **思考翻译插件（`kimicode-plus.kct`）**：适配自独立版仓库 [wssz527/kimi-cot-translate](https://github.com/wssz527/kimi-cot-translate)（MIT License），迁移为 KimiCode+ 插件运行时实现。完整说明见 [plugins/kct/LICENSE](plugins/kct/LICENSE) 与 [plugins/kct/NOTICE.md](plugins/kct/NOTICE.md)。

### 非官方与商标声明

KimiCode+ 是非官方社区开源工具，与 Moonshot AI / Kimi 无隶属、赞助或背书关系，不修改官方程序安装包。`Kimi`、`Kimi Code` 及 Monitor 中沿用的官方 Rive 蓝球形象均归其各自权利人所有，此处仅用于说明互操作与界面适配对象。

<div align="center">

# KimiCode+

**Kimi Code Desktop 开源模块化增强套件**

额度看板 · 思考翻中文 · 模型参数可视化 · 多账号不中断切换 · 任务总览悬浮窗 · 17 项按需官方扩展

[![Latest Release](https://img.shields.io/github/v/release/wssz527/kimicode-plus?label=Release&color=1a88ff)](https://github.com/wssz527/kimicode-plus/releases/latest)
[![Platform](https://img.shields.io/badge/Platform-macOS%20%7C%20Windows-2f3640)](#30-秒上手)
[![License: MIT](https://img.shields.io/github/license/wssz527/kimicode-plus?color=2ea043)](LICENSE)
[![CNB 国内镜像](https://img.shields.io/badge/%E5%9B%BD%E5%86%85%E9%95%9C%E5%83%8F-CNB%20%E7%9B%B4%E8%BF%9E-00a870)](https://cnb.cool/wssz527/kimicode-plus/-/releases)

不修改官方安装包 · 直接融入原生界面 · 免额外运行环境 · 国内镜像直连与签名热更新

[效果预览](#效果预览) · [30 秒上手](#30-秒上手) · [功能一览](#功能一览) · [安全与更新](#安全隐私与更新) · [插件开发与源码构建](#开发者与源码构建)

</div>

---

## 为什么做 KimiCode+

日常重度使用 Kimi Code Desktop 时，很多高频需求都散落在命令行或配置文件里：看不到 5 小时与每周额度余量、英文思考过程阅读吃力、调整模型思考深度和上下文上限要手改配置、多个订阅账号撞限时要退出重登、同时跑几个任务时要来回切窗口点批准。

KimiCode+ 以单一可执行文件在本地运行，**不修改官方客户端安装包**，直接复用 Kimi Code 自身的桌面界面：

- **开箱即用 4 项高频体验增强**：首次接入自动启用 `Monitor` 额度看板、`思考翻译`、`模型能力配置`、`子代理与权限`，装完就有直观提升。
- **17 项官方扩展按需安装**：多账号不中断切换、缓存保活与撞限续跑、会话并排、定时任务、任务总览悬浮小窗、飞书/钉钉完工推送等，全部收纳在官方「设置 → 插件 → KimiCode+」卡片目录中，用哪个装哪个。
- **原生融入、单点隔离**：增强入口归位在官方对应的设置页、侧栏和输入框工具栏；官方发新版时按运行时契约探针逐项放行，单点变化只回落对应入口，不牵连其他功能。
- **国内免代理直连 + 签名热更新**：下载、核心自更新与官方插件热更新默认优先走 [CNB 国内镜像](https://cnb.cool/wssz527/kimicode-plus/-/releases)、GitHub 自动兜底，全程执行 Ed25519 签名与 SHA-256 校验。

---

## 效果预览

<p align="center">
  <img src="docs/images/plugin-catalog.png" alt="KimiCode+ 扩展目录" width="100%" />
  <br />
  <sub>内嵌在 Kimi Code「设置 → 插件 → KimiCode+」的分场景卡片目录：4 个核心插件开箱启用，其余 17 项扩展按需一键安装</sub>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/plugin-install-modal.png" alt="官方签名插件两步极简确认安装" width="100%" />
      <br />
      <sub><strong>两步极简安装</strong>：官方签名校验，清楚标明用途与装完入口，无冗长权限墙</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <img src="docs/images/cockpit-hud.png" alt="任务总览置顶悬浮小窗" width="100%" />
      <br />
      <sub><strong>任务总览悬浮小窗</strong>：一屏盯紧多个并发会话，不切窗口直接批准、拒绝或跳回对话</sub>
    </td>
  </tr>
</table>

---

## 30 秒上手

### 第 1 步：下载对应平台压缩包

从任意发布源下载最新版压缩包（两边产物逐字节一致，国内优先推荐 CNB 镜像）：

- **国内直连镜像**：[CNB Releases](https://cnb.cool/wssz527/kimicode-plus/-/releases)
- **GitHub 官方源**：[GitHub Releases](https://github.com/wssz527/kimicode-plus/releases/latest)

| 系统与架构 | 下载文件名 |
|---|---|
| macOS Apple Silicon（M1 / M2 / M3 / M4） | `enhanced-kimi-<版本>-darwin-arm64.tar.gz` |
| macOS Intel | `enhanced-kimi-<版本>-darwin-amd64.tar.gz` |
| Windows 64 位 | `enhanced-kimi-<版本>-windows-amd64.zip` |

> 每个压缩包仅约 8.5–9 MB，无需安装 Go、Node.js 或独立浏览器运行时。

### 第 2 步：解压并首次接入

#### macOS

1. 正常打开官方 Kimi Code 桌面端。
2. 解压下载的压缩包，在解压目录打开终端运行（Intel 机型把 `arm64` 换为 `amd64`）：

   ```bash
   chmod +x ./enhanced-kimi-darwin-arm64
   ./enhanced-kimi-darwin-arm64 --allow-daily-instance
   ```

   > 若 macOS 首次提示无法验证开发者：先对照同版本 `SHA256SUMS` 核对文件摘要；尝试运行后前往「系统设置 → 隐私与安全性」点击「仍要打开」并确认，再重新执行上方命令（[Apple 官方步骤](https://support.apple.com/zh-cn/102445)）。

3. 打开终端输出的本地配对地址完成首次接入，然后前往 Kimi Code「设置 → KimiCode+ → 状态与诊断」，开启 **「随 Kimi Code 启动自动接入」**。

   开启后，KimiCode+ 会把核心复制到应用数据目录并在 `~/Applications/KimiCode+.app` 创建手动入口；之后登录系统自动常驻，日常正常打开 Kimi Code 即可自动生效，原下载压缩包可以直接删除。

#### Windows

1. 将 `.zip` 解压到可写目录，在该目录打开 PowerShell 运行：

   ```powershell
   .\enhanced-kimi-windows-amd64.exe launch --allow-daily-instance
   ```

   命令会自动启动或复用增强核心，并拉起或接入官方 Kimi Code，支持安装在非 C 盘的客户端。若启动器找不到宿主，可将 `--kimi-exe` 指定为实际的 `Kimi Code.exe` 完整路径（路径含空格时保留引号）：

   ```powershell
   .\enhanced-kimi-windows-amd64.exe launch --allow-daily-instance --kimi-exe "D:\Apps\Kimi Code\Kimi Code.exe"
   ```

   校验通过的安装路径会保存在启动器配置中，供后续启动、核心更新和自动接入继续使用；如果移动了 Kimi Code 的安装目录，重新指定一次即可。

2. 首次接入后，前往 Kimi Code「设置 → KimiCode+ → 状态与诊断」，开启 **「随 Kimi Code 启动自动接入」**。之后登录 Windows 时自动运行增强核心，从开始菜单、桌面或任务栏照常打开 Kimi Code 即可。

---

## 功能一览

### 开箱即用（4 项默认预装插件）

首次启动自动启用；如果你手动关闭或卸载某一项，后续版本更新会保留你的选择，不会强制装回。

| 扩展名 | 解决什么问题 | 使用入口 |
|---|---|---|
| **Monitor** | 左侧栏底部常驻显示 5 小时/每周额度、每日用量及 DeepSeek / Moonshot / BigModel 等外部余额 | 左侧栏底部额度看板 |
| **思考翻译** | 自动把英文思考过程翻成中文，代码块与链接保持原样，随时可切回原文 | 回复里的「思考过程」块 |
| **模型能力配置** | 可视化配置图片/视频输入、工具调用、思考深度（`low` 到 `max`）与上下文/输出上限，支持 `models.dev` 一键补全 | 设置 → 模型供应商 / 通用 |
| **子代理与权限** | 可视化调整子代理模型池、运行时限、单轮步数上限与危险命令拦截规则 | 设置 → 智能体与会话 |

### 按需扩展目录（17 项官方扩展）

在 Kimi Code「设置 → 插件 → KimiCode+」按 5 大场景浏览，点「安装 → 确认安装」即可在线拉取并立即生效：

#### 1. 核心配置与额度
- **多账号切换**：同时登录多个订阅账号并查看余量，撞限时一键切号接着跑当前任务（忙态自动排队等待，凭证经系统钥匙串加密保管）。入口：`设置 → 账户 / 头像菜单`。
- **缓存保活与续跑**：空闲时按模型实测窗口定时保住对话缓存（发极短探针后经官方 `:undo` 撤回，带预算与熔断保护），遇限流暂停时等待额度恢复自动续跑。入口：`输入框工具栏 / 设置 → 缓存`。
- **项目配置方案**：按不同项目文件夹记住常用模型与权限预设，切换项目时一键套用。入口：`右侧面板「项目配置方案」`。

#### 2. 对话效率与协作
- **方案规划**：从网页或本地项目整理需求方案，编辑确认后一键交给新对话或已有对话执行。入口：`右侧面板「方案规划」`。
- **会话并排**：在同一个聊天窗口里最多并排显示 3 个对话，方便边看边对照。入口：`顶栏会话信息 → 会话并排`。
- **提示词与收藏**：输入框一键插入常用提示词，收藏优质回答，支持自动打码密钥后导出分享图。入口：`输入框工具栏「提示词」`。
- **临时免确认**：给当前对话开启限时自动放行，跑测试不再反复点允许，危险命令依然拦截。入口：`输入框工具栏「免确认」`。

#### 3. 自动执行与盯盘
- **定时任务**：按计划时间自动向指定项目发消息执行任务，电脑关机错过也支持补跑或跳过策略。入口：`左侧栏「定时任务」`。
- **任务接力**：把复杂任务拆成规划、开发、审查等步骤，按条件自动交给不同模型顺序接力。入口：`左侧栏「任务接力」`。
- **任务总览**：一屏看清所有运行中、待审批和异常卡住的对话，附带可置顶悬浮小窗，不切窗口就能批准、拒绝或一键拉回前台。入口：`左侧栏「任务总览」`。
- **消息推送与提示音**：任务完成、报错或等待确认时推送到飞书、钉钉、自定义 Webhook，或播放自定义提示音。入口：`右侧面板「消息推送」`。

#### 4. 排错与防踩坑
- **防卡死提醒**：发现 AI 反复报错打转、长时间卡住或缓存命中骤降时及时告警，支持一键中止。入口：`右侧面板「防卡死提醒」`。
- **实测核对**：汇总对话里真实运行过的构建与测试命令及结果，核对 AI 是否真的测过并导出报告（隔离沙箱运行）。入口：`右侧面板「实测核对」`。
- **分支冲突提醒**：多开对话改代码时只读检查各个 Git Worktree 改动的文件重叠，提前预警避免覆盖（隔离沙箱运行）。入口：`右侧面板「分支冲突」`。
- **MCP 与报错排查**：一键探测已配置的 MCP 服务连通性，把连续重试的噪音报错归因到最初根因（隔离沙箱运行）。入口：`右侧面板「报错排查」`。

#### 5. 界面与个性
- **外观微调**：自定义聊天区宽屏、主题强调色、紧凑排版与代码字号，停用后立即恢复原样。入口：`扩展详情 → 外观微调`。
- **桌面宠物**：在窗口角落养一只会动的小像素宠，支持导入自定义像素图集（兼容 Codex 9/11 行图集），待审批时举牌提醒。入口：`窗口右下角 / 右侧面板`。

---

## 安全、隐私与更新

- **不修改官方包体，跨版本契约兼容**：通过进程签名核验、本机 Loopback 边界检查与 11 项 DOM/API 运行时契约探针按点位接入，不改动官方程序文件。已在 `1.3.4`–`1.5.1` 及更新的 Kimi Code 桌面端版本运行，官方改版影响单个挂载点时自动回落，不影响其余功能。
- **加密凭据交由系统钥匙串托管**：多账号凭证采用 PBKDF2-SHA256 + AES-256-GCM 加密存放在独立库中，密钥由 macOS Keychain / Windows DPAPI 托管，启动免密自动解锁；切换前先备份再原子写入，失败自动回滚。
- **三轨独立签名更新（国内镜像优先）**：主程序二进制、宿主 UI 资源包与 20 个官方插件各自独立更新，优先从 CNB 国内镜像拉取、失败自动回退 GitHub Releases，均经内置 Ed25519 公钥验签与 SHA-256 校验；新版健康检查通过后才切换，异常自动回退。
- **第三方扩展能力门禁与沙箱隔离**：支持从本地文件夹或 `.zip` 安装第三方增强插件；第三方插件安装前必须逐项审查并确认授权清单，高权限能力需显式二次确认，面板类插件支持 `sandbox="allow-scripts"` 隔离 iframe 运行。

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
1. 打开 Kimi Code「设置 → 插件 → KimiCode+」，点击右上角 **+ 本地安装**。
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

本项目以 [MIT License](LICENSE) 开源。各平台发布压缩包均附带 `LICENSE` 与第三方声明 `THIRD_PARTY_NOTICES.txt`；在 Kimi Code「设置 → KimiCode+ → 状态与诊断 → 开源许可」及各插件详情页均可直接查看对应声明。

### 上游适配致谢

- **Monitor 增强插件（`kimicode-plus.monitor`）**：界面结构、样式、交互与中文文案基于开源项目 [bfjnbvf/kimi-code-monitor](https://github.com/bfjnbvf/kimi-code-monitor)（commit `1d529f0b424a708971cfac097238df444f3b5beb`，MIT License）二次适配，**感谢原作者十叶**。Rive 运行时与 `kimi_avatar_web-PnsTWI-X.riv` 沿用上游分发方式；余额数据层与核心通信接口为 KimiCode+ 独立实现（见 `internal/quota/`）。完整声明见 [plugins/monitor/LICENSE](plugins/monitor/LICENSE) 与 [plugins/monitor/NOTICE](plugins/monitor/NOTICE)。如遇到本适配版问题，请在本仓库提交 Issue。
- **思考翻译插件（`kimicode-plus.kct`）**：适配自独立版仓库 [wssz527/kimi-cot-translate](https://github.com/wssz527/kimi-cot-translate)（MIT License），迁移为 KimiCode+ 插件运行时实现。完整说明见 [plugins/kct/LICENSE](plugins/kct/LICENSE) 与 [plugins/kct/NOTICE.md](plugins/kct/NOTICE.md)。

### 非官方与商标声明

KimiCode+ 是非官方社区开源工具，与 Moonshot AI / Kimi 无隶属、赞助或背书关系，不修改官方程序安装包。`Kimi`、`Kimi Code` 及 Monitor 中沿用的官方 Rive 蓝球形象均归其各自权利人所有，此处仅用于说明互操作与界面适配对象。

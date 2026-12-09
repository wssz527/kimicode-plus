# KimiCode+ 项目分层蓝图

维护入口见[根级所有权和发布契约](../AGENTS.md)。本文记录阶段 1 核实的依赖图、兼容边界和后续拆解顺序。全仓分成 L0–L5 六个核心及宿主层，独立插件标为 L6。`internal/` 的迁移与历史支线单独归档，包级映射与完整直接 import 表见 [internal/AGENTS.md](../internal/AGENTS.md)。

## 全仓架构与依赖方向

实线指源码 import 或消费者对稳定接口的调用。虚线指构建嵌入或发布，标签说明载荷方向。图中的 Go 层级是所有权，数值顺序不能取代包级依赖检查。

```mermaid
flowchart LR
    subgraph core[六层中的 Go 核心]
        infra["L0 基础设施"]
        domain["L1 领域服务"]
        native["L2 原生宿主接入与跨平台桥"]
        kernel["L3 插件微内核与安全边界"]
        control["L4 控制面与 CLI"]
    end
    subgraph host[官方 Kimi Code 宿主]
        app["macOS / Windows 客户端和 KAP"]
        ui["L5 前端宿主注入层"]
    end
    plugin["L6 独立插件包"]
    releases["核心发布 / plugins-latest"]
    control --> native
    control --> kernel
    control --> domain
    control --> infra
    native --> domain
    native --> infra
    native -->|附着与 KAP| app
    kernel --> domain
    kernel --> infra
    domain --> infra
    ui -->|宿主桥与核心 HTTP API| control
    plugin -->|SDK 与贡献点| ui
    plugin -->|受控动作| kernel
    ui -.->|嵌入产物| native
    control -.->|核心发行| releases
    ui -.->|签名 Host UI 载荷| releases
    plugin -.->|签名插件 ZIP| releases
```

| 使用方 | L0 | L1 | L2 | L3 | L4 | L5 | L6 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| L0 基础设施 | 基元间单向依赖 | — | — | — | — | — | — |
| L1 领域服务 | Go import | 领域间单向依赖 | — | — | — | — | — |
| L2 原生执行 | Go import | Go import | 同层单向依赖 | — | 根级静态公钥/元数据包¹ | 编译期嵌入 UI 产物 | — |
| L3 插件内核 | Go import | Go import | — | 内核内部 | — | — | — |
| L4 控制面与 CLI | Go import | Go import | Go import、接口装配 | Go import、接口装配 | 包装配与入口 | 内嵌静态资源 | 内嵌默认快照和打包输入 |
| L5 Host UI | — | — | — | 经控制面使用插件 API | HTTP 与宿主桥契约 | 前端生产模块 | 加载受验证的插件入口 |
| L6 独立插件 | — | — | — | 通过 SDK 发受控动作 | — | SDK 与贡献点 | — |

¹ L4 表中按所有权列出 `plugins/` 根包。它在 Go DAG 是静态叶端，依赖只有 `internal/pluginpackage`，不依赖控制面。L2 可引用这个包的公钥，与 `internal/server` 无直接 import。L5 加载 L6 与 L6 使用 L5 SDK 是运行时交互。插件包不可直接引入宿主实现或其他包入口。

## 核心依赖、拆包和历史兼容

下图选取控制面、原生适配、微内核与历史支线的关键边。`internal/` 一级机读清单为 26 包，按平台核对了开发机、Windows 与 Linux 的生产 import（Windows 的 `credentials` 额外引用 `platform`）。

```mermaid
flowchart LR
    cli["cmd/enhanced-kimi"] --> server["internal/server"]
    cli --> desktop["internal/desktop"]
    cli --> updater["internal/updater"]
    release["cmd/plugin-release"] --> kernel["internal/plugins"]
    release --> metadata["plugins 根包"]
    server -->|pluginCore 装配| desktop
    server -->|pluginCore 装配| kernel
    server --> gateway["gateway"]
    server --> chat["chat"]
    server --> legacy["browserstore / workspace"]
    server --> migration["kctmigration / monitormigration"]
    migration --> kernel
    bridge["bridge 历史任务桥"] --> desktop
    chat --> desktop
    desktop --> updater
    desktop --> metadata
    updater --> metadata
    metadata --> files["pluginpackage"]
    kernel --> files
    kernel --> services["领域服务与基础设施"]
    desktop --> services
    gateway --> services
    legacy --> services
```

- `desktop`、`internal/plugins` 互不 import。`pluginCore` 将原生动作错误、事件页、订阅状态和 generation 对接插件接口。控制面负责注入依赖以及插件停用、卸载与原生任务的生命周期回调。[`internal/server/plugin_core.go:14`](../internal/server/plugin_core.go#L14) · [`internal/server/server.go:376`](../internal/server/server.go#L376)
- 架构清理禁止改变用户配置写入路径。核心更新只处理自身更新事务、进程接管与回滚；官方 `config.toml` 的直接修改限 `agents.pool.set` 的原子事务分支，其余使用官方 KAP。配置刷新、版本冲突、回读和回滚须一起验证。[`internal/desktop/service.go:873`](../internal/desktop/service.go#L873) · [`internal/desktop/agent_pool.go:788`](../internal/desktop/agent_pool.go#L788)

| 后续拆解顺序 | 当前事实和验收边界 |
| --- | --- |
| 1. 固定原生子域所有权 | [desktop 文件表](../internal/desktop/AGENTS.md) 覆盖 117 个受跟踪文件中除 59 个 `_test.go` 文件外的全部 58 个文件。先缩小 `NativeService` 内部边界，保留 `NativeService` 对外动作、Go 类型和进程生命周期 |
| 2. 提取纯逻辑与 I/O 边界 | 先分离协议值、版本和路径校验，再按垂直边界提取 KAP 传输和 Host UI 校验。保留连接 epoch、watch generation、事件游标、bootstrap 的公开入口、附着锁和平台 build tags |
| 3. 提取带状态的子系统 | 官方配置与账号一并核对写入锁，自动化一并迁移状态、事务与重启恢复；迁移期间走一个兼容入口，禁止双写。规划和定时经接口继续接入控制面 |
| 4. 清退独立工作台 | 旧 `vite.config.ts`、`index.html`、`App`/`AppShell`/`routes`、工作台页面及 `web/dist` 构建已删除，生产行为断言移至 Host UI 与真实插件源树。现役入口为 [`src/host/index.ts`](../web/src/host/index.ts) 的 `installNativeRenderer` 与 [`host-entry.tsx`](../web/src/host-entry.tsx) 的 `mountSurface`，`PageError` 位于 [`components/Surfaces.tsx`](../web/src/components/Surfaces.tsx)。生产 CSS、公共静态资源与三条前端构建保留，逐符号核对 |
| 5. 拆出旧 API 与迁移支线 | `internal/bridge` 已脱离控制面，先核对其测试、文档和可能的外部调用。`desktop.Mock` 的 `/enhance/v1/adapter`、`browserstore`、`workspace` 和 `chat` 兼容路由仍注册。按客户端、API 和持久化数据逐项建立退役证据。`chat` 的规划服务与现役 scheduler、KCT/Monitor 的启用门禁须独立保留至各自兼容窗口结束 |

实际清退要对照 `internal/server/server.go` 的 [旧适配器装配](../internal/server/server.go#L123)、[历史 API](../internal/server/server.go#L294)、[规划装配](../internal/server/server.go#L383) 和 [迁移门禁](../internal/server/server.go#L235)。清理完成的标准包括三条前端产物保持可用、原生宿主入口及插件生命周期回归通过、历史安装和本地存储可按保留条例正常读取。涵盖 macOS 和 Windows 的行为须分别验收。

## 跨层硬编码耦合与解耦设计

| 代码证据 | 当前耦合 | 后续设计及兼容条件 |
| --- | --- | --- |
| [`plugins/catalog.go:36`](../plugins/catalog.go#L36)、[`web/src/lib/pluginCatalog.ts:39`](../web/src/lib/pluginCatalog.ts#L39)、[`internal/server/server.go:202`](../internal/server/server.go#L202) | 官方目录与前端回退目录维护相同的 ID 和部分展示字段。前端还维护 icon、顺序与多会话虚拟项 | 用核心目录作为共有元数据源，前端保留视图专属字段及面向旧核心的兼容回退。由生成或契约测试核对重叠字段。离线、旧 API 和同 ID 本地安装各自验证 |
| [`web/src/host/slot-engine.ts:72`](../web/src/host/slot-engine.ts#L72)、[`web/src/plugin-runtime/ui/kit.ts:102`](../web/src/plugin-runtime/ui/kit.ts#L102)、[`web/src/plugin-runtime/ui/kit.css:703`](../web/src/plugin-runtime/ui/kit.css#L703) | `pet` 有三处固定选择器保留 widget 层级 | 统一浮层角色及 z-index 规则，以宿主认可的 `widget` 层级表达。迁移期间覆盖新旧 Pet 插件，并验证模态、横幅与其他浮层叠放 |
| [`web/src/components/PluginSettings.tsx:206`](../web/src/components/PluginSettings.tsx#L206)、[`:209`](../web/src/components/PluginSettings.tsx#L209)、[`:1994`](../web/src/components/PluginSettings.tsx#L1994) | KCT 和 Monitor 的迁移界面按 ID 挂载 | 控制面返回已验证安装对应的迁移种类及当前门禁状态，Host UI 通过受支持的迁移组件表渲染。保持旧能力提示、强制启用确认和用户同意 |
| [`web/src/components/PluginSettings.tsx:856`](../web/src/components/PluginSettings.tsx#L856)、[`:1418`](../web/src/components/PluginSettings.tsx#L1418)、[`:1509`](../web/src/components/PluginSettings.tsx#L1509)、[`:1532`](../web/src/components/PluginSettings.tsx#L1532) | scheduler 启用提示已考虑 `schedule:manage`，部分启停清理仍精确匹配 scheduler ID | 统一到受支持的调度能力及提示状态，快捷与详情入口共享规则。保留自动附着确认、日常实例显式同意和旧版兼容 |
| [`internal/plugins/netproxy.go:25`](../internal/plugins/netproxy.go#L25)、[`:401`](../internal/plugins/netproxy.go#L401)、[`:608`](../internal/plugins/netproxy.go#L608)、[`internal/plugins/credentials.go:86`](../internal/plugins/credentials.go#L86)、[`:275`](../internal/plugins/credentials.go#L275)、[`internal/plugins/actions.go:855`](../internal/plugins/actions.go#L855)、[`:883`](../internal/plugins/actions.go#L883)、[`:933`](../internal/plugins/actions.go#L933)、[`:992`](../internal/plugins/actions.go#L992)、[`:1034`](../internal/plugins/actions.go#L1034) | KCT 的翻译端点、凭据迁移、设置写入和绑定检查依赖固定插件身份 | 用核心侧、可审计的具名出站策略集中上述约束，仍检查已验签来源、安装凭据、当前配置与 host grant。先做同 ID 本地包拒绝、变更绑定、并发设置和历史安装测试 |
| [`internal/monitormigration/service.go:33`](../internal/monitormigration/service.go#L33)、[`:270`](../internal/monitormigration/service.go#L270)、[`:447`](../internal/monitormigration/service.go#L447)、[`internal/kctmigration/service.go:41`](../internal/kctmigration/service.go#L41)、[`internal/server/server.go:240`](../internal/server/server.go#L240) | Monitor 和 KCT 的迁移门禁由核心装配，旧标记和部分迁移存储按插件 ID 绑定 | 保留明确的迁移注册、来源校验和旧 marker 读取。把门禁状态与 UI 宿主解耦，按兼容策略和迁移数据可用性逐项清退 |
| [`plugins/embed.go:5`](../plugins/embed.go#L5)、[`plugins/catalog.go:439`](../plugins/catalog.go#L439)、[`cmd/plugin-release/main.go:519`](../cmd/plugin-release/main.go#L519)、[`cmd/plugin-release/main.go:160`](../cmd/plugin-release/main.go#L160)、[`internal/desktop/host_ui.go:522`](../internal/desktop/host_ui.go#L522) | 默认内嵌、官方摘要、旧版清单分段和 Host UI 四文件载荷各有协调约束 | 用契约测试保证清单、嵌入表和发布工具一致。保留默认安装与历史分段的区别、旧版摘要白名单、完整性检查和内嵌回退 |

## 插件规模治理与全量 20/20 源树拆分交付

全部 20 个官方插件已完成独立源树（`plugins/<name>-src/`）与自包含单文件发行包（`plugins/<name>/`）的完全分离。拆分以职责、依赖和测试边界为依据；发布时仍由各包提供每个清单入口的单文件模块，所有 `bundle.mjs --check` 逐字节校验通过。

| 源层 | 依赖与测试约束 |
| --- | --- |
| `src/model` | 数据类型、校验、规则和序列化，提供纯函数单测，独立于 DOM 和宿主 |
| `src/services` | 类型化 SDK/bridge、存储与订阅适配。测试授权失败、网络失败、取消与重试。状态层依赖适配接口 |
| `src/state` | 每项功能的状态转换、事件归并和持久化协调。测试恢复、并发、重复事件与卸载时清理 |
| `src/ui`、`src/styles` | 视图、输入、挂载与释放，使用 SDK/UIKit 的主题和宿主能力；测试 DOM 生命周期、错误反馈与不同宿主布局 |
| 构建入口与共享工具 | 入口只装配并导出清单需要的激活、设置或 frame 契约。稳定共享工具优先沉淀到公开 SDK/UIKit，其余纯工具作为编译期依赖内联，按插件独立测试 |

将源树、测试和工具与运行时包隔离，沿用 Monitor 的源树、补丁与构建产物分离方式。用可复现构建生成一个 `renderer.js` 或 `frame.js`，有 `settings.js` 的包为其生成独立单文件。通过真实 loader 测试 Blob URL 导入、声明资源、生命周期、清单能力及签名 ZIP 一致性。运行期禁止相对导入、动态分块、跨插件代码依赖和源文件混入发行包。许可证和归档中既有运行资源继续纳入摘要。[Monitor 构建入口](../plugins/build/monitor.mjs) · [插件 Blob loader](../web/src/plugin-runtime/loader.ts) · [插件目录维护指南](../plugins/AGENTS.md)

[插件审计积压](PLUGIN_AUDIT_BACKLOG.md)记录各包的风险、演进次序、验收条件和发布边界。[20 个官方插件目录指南](PLUGIN_AUDIT_BACKLOG.md#20-个官方插件全景)、[Monitor 源树](../plugins/monitor-src/AGENTS.md)及[示例插件](../plugins/example-hello/AGENTS.md)等共 30 份子级 `plugins/*/AGENTS.md`（20 个官方发行目录 + 9 份独立 `*-src` 源树指南 + `example-hello`），可查实际入口、模块责任、验证命令、权限、生命周期与兼容约束。

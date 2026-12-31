# 原生宿主接入与跨平台桥

先读[核心包地图](../AGENTS.md)。本包拥有 Kimi Code 进程附着、KAP 客户端和会话交互、自动化及 Host UI 注入。插件微内核由 `internal/plugins` 所有，双方由 `internal/server/plugin_core.go` 接线。更改原生接入、核心内嵌 bootstrap 或 Go 契约时走核心发布。

### 文件归属

表中按子域列出维护入口，路径相对此目录，夹具按主要测试对象归组。

| 子域 | 完整文件归属 | 职责 |
| --- | --- | --- |
| 宿主附着、CDP 与平台接入 | `attach_lock.go`、`attach_service.go`、`auto_attach_background.go`、`cdp.go`、`cdp_platform_darwin.go`、`cdp_platform_other.go`、`cdp_platform_windows.go`、`inspector_fuse.go`、`launch_agent.go`、`launcher_darwin.go`、`launcher_other.go`、`managed_core_darwin.go`、`pairing.go`、`reopen_sessions.go`、`windows_attach_state.go`、`windows_autostart_windows.go`、`windows_cdp.go`、`windows_host.go`、`windows_launcher.go`、`windows_live_windows.go`、`windows_main.go`、`windows_processes_windows.go`、`windows_quit_windows.go`、`windows_reopen_windows.go`、`windows_shortcuts.go` | 实例发现、进程和端口身份校验、隔离配对、CDP 生命周期、LaunchAgent、Windows 启动器与附着状态、重开前会话校验。`attach_service.go` 负责将 UI 重新附着接入同一流程 |
| KAP 客户端与事件总线 | `activity.go`、`events.go`（门面）→ `eventbus/bus.go`、`kap.go`、`kap_events.go`、`context_images.go`、`service.go`、`mock.go`、`transport.go` | KAP 请求、WebSocket 帧、订阅及事件投影；`context_images.go` 负责 `sessions.contextMedia` / `sessions.mediaImage` 轻量图片引用与鉴权取图（历史列表触及 8 MiB 响应上限并截断时沿用同一游标缩小分页，每服务两路并发、192 项缩略图缓存，缓存命中无需等待取图，先验尺寸再解码。桌面 API 使用 `tasks:read`，插件使用独立的 `sessions:media`）；有界事件总线已拆入单向子包 `eventbus/` 供 `desktop` 与 `chat` 共享，`NativeService` 持有跨域装配、动作入口和会话状态，`mock.go`、`transport.go` 保留旧桥的接口与模拟适配 |
| 官方配置、模型、子代理池、多账号 | `accounts.go`、`agent_pool.go`、`agent_pool_v2.go`、`toml_facade.go`（门面）→ `tomlcfg/{toml_validate.go,agent_pool_toml.go,agent_pool_atomic_*.go,pool_ordered.go}`、`provider_{models,access,transaction,discovery}.go` | 官方配置读写与回读、模型和供应商、受控原子 TOML 校验与改写（已拆入 `tomlcfg/` 子包）、账号切换和官方配置快照 |
| 浏览器扩展桥接适配 | `extbridge_catalog.go`、`extbridge_service.go`、`extbridge_protocol.go`（门面）→ `extproto/protocol.go` | 消费共享 `internal/extbridge` 核心，负责 Kimi Code 模型目录解析、离线回读与 OpenAI/Anthropic/Responses/Gemini 协议转换（纯协议转换已拆入 `extproto/` 子包） |
| 缓存、保活与续跑 | `automation.go`、`automation_scheduler.go`、`cache_keepalive.go`、`cache_service.go`、`idle_keepalive.go`、`idle_keepalive_fork.go`（官方 K3.2 Flash 临时副本，按副本与提示 ID 核实回合和用量）、`recovery.go`、`session_hold.go` | 缓存观测、自动压缩、空闲保活及收据、429 续跑、请求去重、会话接管和重启后不确定态恢复 |
| Host UI 注入与热更 | `host_ui.go`（门面）→ `hostui/hostui.go`、`inject.go`、`assets/bootstrap.js`、`assets/provider_enhance.js`、`assets/renderer.js`、`testdata/bootstrap_url_probe.cjs`、`testdata/plugin_window_probe.cjs` | 安装 bootstrap 和渲染模块、静态及签名载荷选择、校验、切换、重新附着和失败回滚（热更与验签核心已拆入 `hostui/` 子包，`assets/*` 保留在 `desktop` 供 `embed_webassets.sh` 复用）。`inject.go` 也承载 macOS 附着的注入阶段。`core.fetch` 仅对主动声明 `acceptMediaJSON` 的两种插件读图请求以 `bodyJSON` 回传成功响应，其他请求与旧桥继续使用 `bodyBase64` |
| 规划流、定时适配、额度与诊断 | `contracts.go`、`diagnostics.go`、`planner_stream.go`、`quota_service.go`、`scheduler_adapter.go` | 宿主版本和契约探针、日志摘要、规划 KAP 流式读取、额度刷新、与 `internal/scheduler` 的执行器适配 |

### 锁与状态所有权

- Windows 宿主路径优先使用显式参数、已验证的当前进程及安装记录；`launcher-config.json` 保存通过 PE/Electron 校验的实际宿主路径供核心更新与自动接入复用。移动安装目录后可重新发现或用 `--kimi-exe` 指定，不得回退为仅查 `%LOCALAPPDATA%\Programs\Kimi Code`。

- 守卫式续跑的顺序为 `switchMu` → `automationMu`，见 `recovery.go` 的检查并提交路径。账号切换使用 `switchMu`，从而不能插入续跑的身份核对与提交之间。定时任务创建会话和发送提示词各自用 `switchMu.TryRLock()` 覆盖 KAP 操作，遇到切换中的写锁时终止该次操作。账号草稿及快照用 `accountMu`，当前 `switchMu` 外层的用法见 `accounts.go`。保留跨进程附着锁与 `attachOpMu` 的现有串行边界，所有重附着路径复用它们。
- `watchOpMu` 串行化订阅状态转换和 RPC，`watchMu` 保护引用及 generation；RPC 期间释放引用表锁。取消/重放失败只能清理所对应的 generation。首订阅与末释放共享官方连接，核心内部监听独立保留；禁止插件关闭时取消别的持有者的官方订阅。`KAPClient` 连接 epoch、`NativeService` 引用映射及 `EventBus` 游标各自负责所对应的状态，前端消费其投影。
- 子代理池和供应商模型写入共用 `acquireProviderModelsLock`，必要的 `config.toml` 事务在该路径内使用文件锁、原子替换及 KAP 回读。官方配置值由 KAP 回读，禁止增加 UI 或插件私有副本作为配置权威。
- 官方会话由 KAP 数据和帧驱动，`NativeService` 的缓存是会话投影；自动化的待确认发送、收据和恢复由现有 `automation_intents` 及版本/账号守卫维护。进程重启后的未知送达不能等价为未发送。附着由现有运行时记录和进程身份驱动，Windows 自动启动以其 marker 为准。禁止按显示文字、临时 UI 标志或并行持久化表推导第二套状态机。
- `AttachNative` 和 `RunWindowsLauncher` 在解析或清理资源、操作宿主前检查实际核心是否达到 `webassets.MinHostUICoreVersion`。仅有显式配对参数时通过鉴权健康接口确认版本。若版本无法确认或过低，保留现有接入与资源。Host UI 由解析后的已验签 `active` 或内嵌载荷驱动。外部包只有在 `entry.Version` 严格高于 L0 `webassets.EmbeddedHostUIVersion`（当前内嵌 `0.2.44`，适配 Kimi Code 1.9 设置布局、已安装插件列表中的核心管理条目与独立增强插件页，按本次更新分组展示新功能，本地规划显式选用思考程度时传递已确认的配置修订号，图片侧边预览通过 `sessions:media` 由扩展插件提供且新功能提示直达插件卡片，含分项已读的新功能提示、供应商表单版本校验、由 KimiCode+ 设置控制的会话并排入口和任务总览权限桥，最低核心 `0.2.37`）且满足 `minCoreVersion` 时才激活；同版、预发布旧版或非法版本回退内嵌，合法陈旧 `active` 在目录锁内复核清单与内容摘要后安全清理，清理失败不得误删替换包。保留 `host_ui.go` 的目录锁、整包验证、重附着、失败隔离和回滚顺序；签名、SemVer、摘要与归档校验复用 `internal/webassets`，不得 import `internal/plugins`。渲染代码按 [web/AGENTS.md](../../web/AGENTS.md) 的入口维护。
- 自动接入 `SkipCurrent` 采用三态判定：超时、429、5xx、查询暂不可达返回 `skipped` 并保留旧桥与状态文件，不重注入；已验证核心 PID 与 runtime 身份摘要 10 秒内复用；CDP 临时端口在正式 bootstrap 前按阶段预算续期且保留有界关闭，Host UI 热更隔离仅在可归因于资源包安装/加载阶段失败且排除 CDP 传输断连与旧桥健康存活时触发。`--background` 自动接入按 45 秒健康节流与指数退避收敛 WatchPaths 心跳唤醒。

### 兼容拆包次序

1. 先用本表确定所有者，在现有包内收窄参数和回调，保留 `NativeService`、`KAPClient` 与 `AttachOptions` 的对外形状。
2. 优先分离纯值处理和平台无关校验，再将 KAP 传输、Host UI 归档与签名校验提取为单向依赖。平台入口和 build tags 随原契约成组验证。拆分期间保留 HTTP 路由、KAP 帧、事件序列及注入入口的兼容门面。
3. 在传输稳定后再拆官方配置、账号切换、缓存及续跑。把每套锁、事务、状态更新和测试作为整体迁移。最后整理 `service.go` 的装配与路由，规划和定时继续通过窄接口接入。

从仓库根目录运行本包及桥接方的测试。涉及真实宿主时按根级隔离约定验收，Windows 原生行为须在对应平台验证。

```sh
go test ./internal/desktop/... ./internal/server/... ./cmd/enhanced-kimi/... -count=1
```

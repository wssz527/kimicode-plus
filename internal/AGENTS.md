# Go 核心分层与依赖边界

从[根级所有权说明](../AGENTS.md)进入。使用 `go list` 核对 macOS、Windows 和 Linux 的生产 import。当前 `internal/` 共有 **30 个包**（26 个一级包 + `desktop` 下的 4 个单向子包 `eventbus`、`tomlcfg`、`extproto`、`hostui`），其中包括共享打包规则 `pluginpackage` 与双仓参数化共享的 `extbridge`。`updater/cmd/sign-manifest` 是额外的嵌套命令。迁移与历史支线单独归档，不复用全仓 `L5`（前端宿主注入层）编号。

| 层 | 包 | 职责 |
| --- | --- | --- |
| L0 基础设施 | `extbridge`、`httpx`、`platform`、`pluginpackage`、`redact`、`security`、`storage`、`webassets` | 品牌参数化浏览器扩展 MITM 桥接核心（与 KimiWork+ 字节级共享）、HTTP 编解码、平台文件与进程锁、后台命令及 Git 进程树管理、插件文件过滤、脱敏、回环与权限防护、SQLite、静态资源嵌入、共享签名/SemVer/摘要/Host UI 归档校验 |
| L1 领域服务 | `cache`、`config`、`credentials`、`provider`、`quota`、`registry`、`scheduler`、`usage` | 缓存和会话记录、核心自身配置、凭据保险库、供应商访问、额度、模型注册、调度、用量账本 |
| L2 宿主接入与执行桥 | `desktop`（含子包 `desktop/eventbus`、`desktop/tomlcfg`、`desktop/extproto`、`desktop/hostui`）、`chat`、`updater` | 官方进程附着、KAP/事件总线、安全 TOML 原子改写、扩展多协议转发与 Host UI 签名热更；独立聊天兼容 API 与现役规划服务；核心更新校验、事务、回滚与监督 |
| L3 插件微内核 | `plugins` | 清单、能力授权、身份和生命周期、动作、安全原语、签名更新 |
| L4 控制面 | `gateway`、`server` | 可选本机兼容模型网关、HTTP 装配和跨层适配 |
| 迁移与历史支线（独立归档） | `browserstore`、`workspace`、`kctmigration`、`monitormigration` | 仍注册的历史浏览器会话库和工作区 API，以及 KCT/Monitor 迁移路由和启用门禁 |

### 已核实的生产依赖 DAG

箭头表示直接 import，左边使用右边。省略标准库及外部模块。`plugins (根)` 指 `enhancedkimi/plugins`，区别于 `enhancedkimi/internal/plugins`。

| 包 | 直接的仓库内依赖 |
| --- | --- |
| `extbridge`、`httpx`、`platform`、`pluginpackage`、`quota`、`redact`、`storage`、`webassets` | 无 |
| `desktop/eventbus` | 无 |
| `desktop/tomlcfg` | `platform` |
| `desktop/extproto` | `extbridge` |
| `desktop/hostui` | `webassets`、`plugins (根)` |
| `security` | `httpx` |
| `cache`、`config` | `storage` |
| `credentials` | `httpx`、`storage`；Windows 额外依赖 `platform` |
| `provider` | `credentials`、`httpx`、`security`、`storage` |
| `registry`、`usage` | `httpx`、`storage` |
| `scheduler` | `platform`、`security`、`storage` |
| `updater` | `platform`、`security`、`plugins (根)` |
| `desktop` | `cache`、`config`、`credentials`、`desktop/eventbus`、`desktop/extproto`、`desktop/hostui`、`desktop/tomlcfg`、`extbridge`、`httpx`、`platform`、`provider`、`quota`、`redact`、`registry`、`scheduler`、`security`、`storage`、`updater`、`webassets`、`plugins (根)` |
| `chat` | `platform`、`config`、`credentials`、`desktop/eventbus`、`httpx`、`provider`、`security`、`storage`、`usage` |
| `plugins` | `platform`、`credentials`、`httpx`、`pluginpackage`、`redact`、`security`、`storage`、`webassets` |
| `gateway` | `config`、`provider`、`security`、`usage` |
| `browserstore` | `config`、`credentials`、`httpx`、`security`、`storage` |
| `workspace` | `platform`、`config`、`httpx`、`storage` |
| `kctmigration`、`monitormigration` | `httpx`、`plugins` |
| `server` | `platform`、`browserstore`、`chat`、`config`、`credentials`、`desktop`、`gateway`、`httpx`、`kctmigration`、`monitormigration`、`plugins`、`provider`、`registry`、`scheduler`、`security`、`updater`、`usage`、`webassets`、`workspace`、`plugins (根)` |
| `plugins (根)` | `pluginpackage` |
| `updater/cmd/sign-manifest` | `plugins`、`updater`、`plugins (根)` |

- 保持图无环。L0 和 L1 不反向引用宿主实现、插件内核或控制面。L2 既有同层顺序为 `chat` → `desktop/eventbus`、`desktop` → `desktop/{eventbus,tomlcfg,extproto,hostui}` + `updater`。迁移和历史支线由 `server` 按现有路径装配，基础包不向这些支线倒挂。
- `desktop` 和 `internal/plugins` **互不 import**。二者共同消费 L0 `webassets` 的签名清单、SemVer、内容摘要与 Host UI 归档校验原语；`webassets.EmbeddedHostUIVersion` 是内嵌 Host UI 的独立版本，不用核心版本替代。[`server/plugin_core.go`](server/plugin_core.go) 的 `pluginCore` 适配动作、错误、事件页和 watch generation。`server/server.go` 注入 `UseCore`、watch 清理及基于能力的生命周期回调（不再按插件 ID 硬编码）。`desktop`、`updater` 使用的根包提供静态元数据或公钥。新增能力通过消费方的小接口加控制面装配，不建立双向依赖。
- `internal/config` 保存核心自身设置。核心更新、监督、修复和附着严禁写 `~/.kimi-code/config.toml` 或指定 `KIMI_CODE_HOME` 下的 `config.toml`。官方配置通过 KAP API 管理，直接文件写入只允许 `agents.pool.set` 的必要事务分支走 `desktop/tomlcfg`，对旧字节做并发校验、原子替换、KAP 回读与条件回滚。保留用户其它字段、注释和现有文件安全检查。
- `desktop` 的会话和宿主生命周期由官方状态与既有状态机驱动。插件授权、完整性和安装生命周期由 `internal/plugins` 驱动。禁止新增旁路状态或由前端代替安全策略。
- 原 `bridge` 包已移除（空遗留表由 `storage.CleanupRetiredBridgeTables` 一次性清理，`server` 仅保留空 `bridge` 健康项兼容旧更新器）。`browserstore`、`workspace`、`chat` 的旧 UI 已退役，但服务仍注册路由。清理依据由 [架构蓝图](../docs/PROJECT_LAYERING.md) 持有。

从仓库根目录核对生产 import、检查及测试。

```sh
go list -f '{{.ImportPath}} {{join .Imports " "}}' ./internal/...
go vet ./cmd/... ./internal/... ./plugins/...
go test ./internal/... -count=1
```

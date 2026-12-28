# 插件微内核与安全边界

本包管理安装、授权、启停、动作、资产和签名更新。`enhancedkimi/plugins` 是核心拥有的包清单、内嵌资源、摘要和公钥输入，单个插件的实现归 `plugins/<name>/`。与 `desktop` 的交互经 `Core` 适配接口与 `internal/server/plugin_core.go` 装配。

| 入口与文件 | 边界 |
| --- | --- |
| `manifest.go`、`capability.go`、`manager.go`、`install.go`、`store.go` | 清单解析与 v1/v2 能力形状、`actionCapability` 服务端授权表、安装/启停/回收、持久化、安装来源和显式同意。保留 safe mode、安装修订、token、授予能力与资源所有者检查 |
| `actions.go`、`adapter.go`、`error.go`、`v2.go`、`platform.go`、`attachments.go` | `Manager.Call`/`runAction` 是公共入口，现有基础动作和 v2 专用能力均经同一授权链。`sessions.contextMedia` 和 `sessions.mediaImage` 仅由 v2 `sessions:media` 授权，`v2.go` 校验会话、图片标识和分页参数。`error.go` 维护 `Error`/`APIError` 对外错误边界。`v2.go` 承接 browser views、订阅、命令、转发及其清理。Windows 能力差异和附件身份检查留在对应核心路径 |
| `official.go`、`update_sign.go`、`update.go`、`catalog.go` | Ed25519 签名清单、当前及历史摘要白名单、已验证官方来源、归档大小及 SHA-256、安装文件 `ContentDigest`、双源下载与版本兼容。更新后的官方身份须能重启再验，官方、内嵌及本地来源的存储/凭据按现有作用域隔离 |
| `blob.go` | 按来源、插件 ID 与授予能力管理二进制数据，保留 `os.Root` 路径约束、格式与容量验证、索引原子落盘及暂存清理 |
| `netproxy.go`、`netguard.go`、`credentials.go` | 按 action、host grant、已验证来源和具名凭据约束出站请求。维持 DNS 校验与 IP 绑定、重定向和地址限制、响应体上限；在核心侧绑定所需凭据 |
| `workspace_read.go`、`../platform/git_*.go` | 受限只读 Git 工作区操作，继续使用受控路径、净化环境、命令超时和输出限制以及平台进程树清理 |
| `notifier_delivery.go` | Vault 中按安装作用域存通道密钥，传输复用地址与 grant 约束；保留去重、并发合并、失败重试和脱敏接口 |
| `legal.go`、`devwatch.go` | 许可与第三方来源元数据，开发目录监听和本地调试安装。开发安装保留本地信任等级 |

当前专用耦合包括 `netproxy.go:25`、`:401`、`:608` 的 `KCTPluginID` 与翻译端点策略，`credentials.go:86`、`:275` 的 KCT 具名凭据与兼容处理，以及 `actions.go:855`、`:883`、`:933`、`:992`、`:1034` 的 KCT 设置变更校验。后续抽象必须等价保留已验证安装来源、端点绑定、存储原子性及凭据隔离。另见 [跨层耦合清单](../../docs/PROJECT_LAYERING.md)。

安全模式在启动恢复、安装与更新提交、启用发布、令牌签发及动作入口复核，防止准备阶段的旧判断覆盖最新状态。能力声明由服务端执行。插件 ID、前端菜单、SDK 类型和签名各自不足以授予动作；授权由安装身份、有效 token、能力、来源、完整性和资源所有权共同确定。禁止把官方信任转给同 ID 的本地安装，禁止让 renderer 读取核心凭据，禁止扩大文件、网络、进程访问或绕开停用、卸载和 tombstone。现有官方确认与本地第三方逐项能力审查遵循根级发布契约。

官方磁盘包读取与官方摘要复用 `internal/pluginpackage.IsRuntimeFile`。`AGENTS.md`、发布说明、其他排除项不进入官方运行时文件集合；发布说明经单独元数据路径读取。本地第三方完整目录摘要有独立契约，勿扩大过滤范围。热更新来源遵循根契约的 CNB 优先、GitHub 回退。

```sh
go test ./internal/plugins/... ./internal/server/... -count=1
go test ./internal/pluginpackage/... ./plugins/... ./cmd/plugin-release/... -count=1
```

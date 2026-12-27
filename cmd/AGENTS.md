# CLI 与发布工具

先读[根级发布契约](../AGENTS.md)和[核心包地图](../internal/AGENTS.md)。本目录维护进程入口与打包工具。更改核心启动或运行行为时同时核对 `internal/server`、`internal/desktop` 和 `internal/updater` 的接口。发布操作遵循根级授权与流程。

| 入口 | 职责 | 所有权边界 |
| --- | --- | --- |
| `enhanced-kimi/main.go` | `runCore` 解析核心参数、初始化数据目录与日志、在回环地址启动 HTTP、装配服务、写入运行时记录并处理生命周期。更新接管由 `internal/updater` 执行。受监督重启先开放健康检查，确认本版本启动结果后才释放内嵌插件、启动自动检查和接入宿主 | 进程参数、接管、监听和退出属于入口。服务装配和路由由 `internal/server` 持有 |
| `enhanced-kimi/resident.go` | `acquireCore` 协调单实例核心，常驻参数决定等待行为，更新子进程遵守监督交接 | 与 `internal/platform` 的锁和 `internal/updater` 的接管协议配套，禁止绕过进程所有权 |
| `enhanced-kimi/attach.go`、`enhanced-kimi/launch.go` | `attach` 使用有效的核心运行时记录处理宿主附着及常驻自动附着入口。`launch` 连接 Windows 启动器适配 | 平台探测、宿主身份验证和注入交给 `internal/desktop`。禁止在 CLI 补写官方配置或复制注入逻辑 |
| `plugin-release/main.go` | `keygen` 生成 Ed25519 种子，`package` 读取官方插件树及发布说明，生成确定性 ZIP 与签名清单。`verify` 用内置公钥核验发布目录，`verify-manifest` 单独核验清单 | 插件清单和签名格式由 `internal/plugins` 定义，内容筛选和元数据来自 `internal/pluginpackage` 与 `plugins/` 根包。Host UI 打包也校验四文件载荷，需与 `internal/desktop/host_ui.go` 对齐 |

`cmd/plugin-release` 面向独立插件通道及其 `hostUi` 条目。核心更新清单由 `scripts/package.py` 组装，签名命令在 `internal/updater/cmd/sign-manifest/`。冻结现有清单字段、签名编码、归档名称及兼容性分段，跨版本改动同时检查历史客户端行为。测试使用隔离目录和测试签名，发布凭据交给发布工作流。

从仓库根目录验证入口及相邻包。

```sh
go vet ./cmd/...
go test ./cmd/enhanced-kimi/... ./internal/updater/... -count=1
go test ./internal/pluginpackage/... ./plugins/... ./cmd/plugin-release/... -count=1
```

启动真实二进制时，沿用根级 `work/` 下独立的 `--data-dir`、`--host-profile` 和 `--kimi-home`。日常实例附着须遵循 `--allow-daily-instance` 的同意边界。

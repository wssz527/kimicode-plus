# L0 静态资源与更新校验原语

`webassets` 只承载核心内嵌静态资源和无控制面依赖的纯校验原语。不得 import `desktop`、`plugins`、`server` 或其它上层包；`desktop` 与 `internal/plugins` 共同消费本包，避免二者直接互相依赖。

## 内嵌 Host UI 版本

- `EmbeddedHostUIVersion` 是四文件内嵌 Host UI 的独立版本，当前为 `0.2.32`（含 Windows 兼容模式主题同步与通知聚焦修复、一次性浏览器扩展新功能引导与一步配置窗、插件资产按需加载、事件轮询故障隔离和面板重挂恢复、内嵌顶栏已安装插件更新提醒、独立批次确认与关闭、M7 共享 DOM 观察/sidebar 宿主服务、插件页已安装/未安装分区、L5 保活探针折叠优化、切号共享读缓存失效及 `keepalive.list`）。它不等于 `server.Version`：核心发版可能不改变 UI 资产。
- 内嵌文件为 `internal/desktop/assets/renderer.js`、`internal/desktop/assets/provider_enhance.js`，以及由 `web/dist-host` 复制到 `dist/host/` 的 `enhancement.js`、`enhancement.css`。
- 任一内嵌文件变化时同步递增该常量，并在发布核对中确认 `hostUi.version` 高于常量、`hostUi.minCoreVersion` 不低于 `MinHostUICoreVersion`（当前 `0.2.23`，当前 Host UI 线依赖共享 DOM/sidebar 宿主总线）才允许外部热更；`release-plugins.yml` 通过 `EKD_HOST_UI_VERSION`/`EKD_HOST_UI_MIN_CORE` 分别运行 `TestHostUIReleaseVersionGate` 与 `TestHostUIReleaseMinCoreGate` 执行这两个门禁。不得用核心版本代替 UI 版本。

## 共享纯原语

- `VerifySignedPluginManifest` / `VerifyHostUIEntry`：冻结 `kimicode-plus.plugins-manifest.v1` 格式、`kimicode-plus-plugins-manifest-v1\n` 签名域、原始 manifest 字节和 Ed25519 信任键校验；`ManifestSigningMessage` 是签名与验证共用的唯一消息构造，禁止在消费方重拼字节。
- `CompareCoreSemver` / `IsValidCoreVersion` / `IsValidHostUIVersion`：统一核心与 Host UI 的 SemVer 2.0 比较、预发布顺序和严格版本语法。
- `ContentDigest` / `SHA256`：统一按相对路径、长度和字节计算目录摘要；调用方负责自己的运行时文件过滤。
- `ValidateHostUIEntry` / `ExtractHostUIArchive`：统一 Host UI 元数据、归档大小、路径、符号链接、重复项、必需文件和整包摘要校验。

```sh
go test ./internal/webassets ./internal/plugins ./internal/desktop -count=1
```

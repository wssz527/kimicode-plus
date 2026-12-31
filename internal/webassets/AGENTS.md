# L0 静态资源与更新校验原语

`webassets` 只承载核心内嵌静态资源和无控制面依赖的纯校验原语。不得 import `desktop`、`plugins`、`server` 或其它上层包；`desktop` 与 `internal/plugins` 共同消费本包，避免二者直接互相依赖。

## 内嵌 Host UI 版本

- `EmbeddedHostUIVersion` 是四文件内嵌 Host UI 的独立版本，当前为 `0.2.44`（适配 Kimi Code 1.9 设置布局、已安装插件列表中的核心管理条目与独立增强插件页，按本次更新分组展示新功能，显式规划思考程度携带配置修订号，图片侧边预览通过独立权限 `sessions:media` 接入从核心 0.2.39 起预装的官方插件 `context-images`，新功能提示直达插件卡片；含分项已读的新功能提示、供应商表单修订校验、由 KimiCode+ 设置控制的会话并排入口、任务总览权限桥及皮肤交接）。它不等于 `server.Version`：核心发版可能不改变 UI 资产。
- 内嵌文件为 `internal/desktop/assets/renderer.js`、`internal/desktop/assets/provider_enhance.js`，以及由 `web/dist-host` 复制到 `dist/host/` 的 `enhancement.js`、`enhancement.css`。
- 任一内嵌文件变化时同步递增该常量，并在发布核对中确认 `hostUi.version` 高于常量、`hostUi.minCoreVersion` 不低于 `MinHostUICoreVersion`（当前 `0.2.37`，包含会话图片独立授权和供应商表单修订校验）才允许外部热更；`release-plugins.yml` 通过 `EKD_HOST_UI_VERSION`/`EKD_HOST_UI_MIN_CORE` 分别运行 `TestHostUIReleaseVersionGate` 与 `TestHostUIReleaseMinCoreGate` 执行这两个门禁。不得用核心版本代替 UI 版本。

## 共享纯原语

- `VerifySignedPluginManifest` / `VerifyHostUIEntry`：冻结 `kimicode-plus.plugins-manifest.v1` 格式、`kimicode-plus-plugins-manifest-v1\n` 签名域、原始 manifest 字节和 Ed25519 信任键校验；`ManifestSigningMessage` 是签名与验证共用的唯一消息构造，禁止在消费方重拼字节。
- `CompareCoreSemver` / `IsValidCoreVersion` / `IsValidHostUIVersion`：统一核心与 Host UI 的 SemVer 2.0 比较、预发布顺序和严格版本语法。
- `ContentDigest` / `SHA256`：统一按相对路径、长度和字节计算目录摘要；调用方负责自己的运行时文件过滤。
- `ValidateHostUIEntry` / `ExtractHostUIArchive`：统一 Host UI 元数据、归档大小、路径、符号链接、重复项、必需文件和整包摘要校验。

```sh
go test ./internal/webassets ./internal/plugins ./internal/desktop -count=1
```

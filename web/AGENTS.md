# 注入式前端与插件宿主

本目录生产入口只有下表三条。修改前先从入口沿 imports 找到目标，提高 UI 或插件的能力需要与 [核心所有者](../internal/AGENTS.md) 交接。独立工作台已退役，不再保留 `dev`、`build`、`preview` 脚本或 `web/dist` 产物。

| 构建命令（在 `web/`） | 入口 | 产物与消费者 |
| --- | --- | --- |
| `npm run build:renderer` | `vite.renderer.config.ts` → `src/host/index.ts` 的 `installNativeRenderer` | `../internal/desktop/assets/renderer.js`。Go `inject.go` 内嵌，由 bootstrap 装载。输出是单文件，构建检查顶层 import/export 和函数形状 |
| `npm run build:host` | `vite.host.config.ts` → `src/host-entry.tsx` 的 `mountSurface` 及运行时导出 | `dist-host/enhancement.js`、`dist-host/enhancement.css`。`../scripts/embed_webassets.sh` 拷贝到 `../internal/webassets/dist/host/` 并生成核心状态根页 |
| `npm run build:sdk` | `tsconfig.sdk.json` → `src/plugin-sdk/index.ts`、`src/plugin-sdk/redact.ts` | `dist-sdk/index.d.ts`、`dist-sdk/redact.d.ts`，仅声明输出。运行时实现由生产 Host UI 提供 |

`src/host/` 维护 DOM 挂载、宿主桥与插件宿主接线。`src/host-entry.tsx`、`src/components/SettingsSurface.tsx`、`src/components/OfficialSettingsSections.tsx`、`src/components/PluginSettings.tsx`、`src/components/SessionGrid.tsx` 是现役宿主 UI 的查找入口。`src/plugin-runtime/` 管理插件载入、能力桥、沙箱、挂载、事件与 UIKit。`src/plugin-sdk/` 定义公开插件契约。`src/api.ts`、`src/native.ts` 和 `src/lib/` 只保留生产入口或现役插件契约实际使用的符号。

### 插件启动与释放

`src/host/plugin-host.ts` 对清单、令牌和入口资源的短暂不可用退避重试。原生 HUD 的加载/超时/重试状态机与 `releasingForRetry` 同窗自关抑制也归 `src/host/plugin-host.ts` 一处维护，经 `PluginHostController.hud` 暴露只读视图供 `index.ts` 订阅渲染提示条。`src/plugin-runtime/` 区分事件通道故障与插件回调错误，按核心每批最多 32 个作用域轮询。只有主窗确认更新或上报致命故障。切换实例时按注册句柄释放，右栏容器短暂消失时保留选择。相关回归见 `tests/plugin-stage2.test.ts`、`tests/runtime-sharing.test.ts` 和 `tests/native-host.test.ts`。

`src/lib/featureNotices.ts` 统一右上角分项已读与旧浏览器扩展提示的兼容。`src/host/slot-engine.ts` 从 0.2.38 起只计最近一期未读，打开目录后按所选功能记已读，往期未读折叠保留。`src/plugin-runtime/contracts.ts` 同时识别旧设置内容区和 Kimi Code 1.9 设置导航旁的内容区。Kimi Code 1.9 由 `src/host/extensions.ts` 在「扩展 → 已安装 → 插件」挂载 KimiCode+ 管理条目，在「市场」「已安装」旁挂载「增强插件」独立标签。仅有官方「扩展」外链、主窗口扩展页缺失时，`slot-engine.ts` 在设置中保留两个回退标签。旧版仍等待原生插件标签和面板就绪，没有分段标签时以可见面板为准。各路径挂载后由 `PluginSettings.tsx` 定位插件和渲染单列目录，`src/lib/pluginCatalog.ts` 组合搜索、安装状态和场景筛选。目录只统计实际插件，`SettingsSurface.tsx` 的「功能入口」单独管理会话并排，继续读取和更新 `features.multiSession`。跳转失败单独提示，保留其他未读项。`src/plugin-runtime/bridge.ts` 和 SDK 使用独立的 `sessions:media` 权限，`bridge-client.ts` 只对插件的两种媒体读取请求使用 `acceptMediaJSON`，兼容旧桥 `bodyBase64`。核心 0.2.39 起首次预装时启用图片侧边预览，当期提示解释读图权限与停用路径，并取代 0.2.37 的旧图片提示。已卸载且可恢复的预装插件依据本地列表提供离线恢复入口，更新目录缺项或陈旧时仍能恢复，恢复后保持停用。按需安装和本地安装仍遵守对应的授权流程，见 `tests/context-images-plugin.test.ts` 与 `tests/host-ux.test.ts`。

### 退役边界与回归位置

独立工作台的 `App`、`AppShell`、`PairingScreen`、`main`、`pages/`、旧路由与宿主单例均已删除。`PageError` 位于现役 `components/Surfaces.tsx`，由 `PluginSettings` 使用。旧管理窗口、模型/凭据页、任务桥页面及 workspace/browser/chat/usage 导入分支不再进入生产图。

仍有效的旧回归已接到真实实现：

- 模型目录、模型池、数字校验与权限读回：`plugins/agent-config-src/`，由 `tests/models.test.ts`、`settings-readback.test.ts`、`dangerous-guard.test.ts`、`management-window.test.ts` 和 `host-ux.test.ts` 覆盖。
- 缓存指标、策略合并、策略写入的读取门控/串行/编辑保护与图表：`plugins/cache-guard-src/`，由 `tests/cache-settings.test.ts` 和 `tests/plugin-cache-guard-v2.test.ts` 覆盖。
- 账号额度、忙碌会话切号与原生菜单：`plugins/accounts-src/` 及发行包，由 `tests/accounts.test.ts` 覆盖。
- 退役文件、旧 npm 脚本与生产插件挂载点：`tests/removed-pages.test.ts`、`tests/settings-hierarchy.test.ts`。

生产 CSS 包含 `src/styles/base.css`、`components.css`、`host.css`、`theme.css`、`surfaces.css`、`plugin-surfaces.css`、`workbench.css`、`native-settings-surface.css` 和 `src/plugin-runtime/ui/kit.css`。`host-entry.tsx` 的 side-effect imports 包括 `workbench.css`，UIKit 还通过 `?raw` 导出。`web/public/` 由嵌入脚本复制，现有 favicon、字体和许可证也属于发行物。

### 宿主共享 DOM 能力

`installNativeRenderer` 在插件激活前安装两个全局能力。宿主自身（body 结构观察、root 主题属性观察、设置对话框观察、`plugin-runtime/theme-watch.ts` 的主题监听）已全部通过总线消费，不再自建观察器；官方插件已接入同一总线——Tweaks 全量消费 `ekdp.dom-observer.v1`（无本地 MutationObserver 降级）并以 `tweaks` owner 消费 `ekdp.sidebar-tidy.v1`，不再自建侧栏整理样式；Monitor 以 `monitor` owner 按需消费 `ekdp.sidebar-tidy.v1`。服务缺失时显式诊断且注册可重试，两条总线均需 0.2.23+ 核心：

- `globalThis[Symbol.for('ekdp.dom-observer.v1')]`：`observe({ target, childList?, subtree?, attributes?, attributeFilter? }, callback)` 返回幂等 dispose。相同 target/options 共享底层 `MutationObserver`，回调接收原生 records。托管判定为「节点自身或任一祖先带 `data-ekdp-managed`」：目标位于托管子树内的记录整体按自写规则静默（宿主写入与嵌套其中的插件节点变更同样过滤，杜绝 ensure 回环）；目标在托管子树外时，纯 managed 新增静默，managed 节点被外部移除照常投递（守护方可感知重建）。无轮询、无空回调，插件卸载必须释放订阅。宿主创建并挂入页面的元素一律经 `markSelfManaged` 打标（`web/tests/host-theme-observer.test.ts` 有源码扫描守卫）。
- `globalThis[Symbol.for('ekdp.sidebar-tidy.v1')]`：`sync(owner, enabled)` 同步注册 owner 并返回幂等 dispose。宿主集中维护安全测量、共享 CSS、`ksb-sidebar-tidy` 和 `data-ekdp-sidebar-tidy-owners`；最后一个 owner 释放时恢复进入服务前的 class/attr。侧栏缺失时只以 body childList（非 subtree）定向等待挂载，侧栏存在时只观察 aside 自身与直接父节点并在重挂时释放旧 target；Tweaks 注册 `tweaks` owner、Monitor 以 `monitor` owner 按需消费，均经 `sync(owner, enabled)` 注册并在关闭或卸载时释放。

宿主 body 结构观察、root 主题属性观察和设置对话框观察均通过该总线；主题同步从定向观察同步派发，不依赖 rAF、无 promise 队列。payload 携带 `themeEpoch`/`themeSeq`：仅最新 `themeSeq` 的失败会安排 250ms 重试，且重试无条件重发当前快照（不与任何历史快照去重，否则较早请求胜出而最新失败时 HUD 会停在旧主题）；`{stale:true}` 视为未应用。bootstrap 在主窗口每次绑定成功时按 config 下发的单调 `themeEpoch`（bootstrap 自增分配，重载后的新页面 epoch 严格大于旧页面，旧页晚到事件既不会被应用也不会推高基线）重置基线并拒绝更旧的 (epoch, seq)；复用 HUD 读取主窗带 150ms 超时与错误隔离（主窗销毁或卡住不影响 focus 与窗口操作队列，失败保留当前主题），读与写之间以 `latestThemeChange` 守卫；背景色仅接受 `#hex` 与逗号式 `rgb()/rgba()` 且 `setBackgroundColor` 失败不阻断 DOM 主题镜像。bootstrap 在主窗口绑定/重载后主动对齐 HUD，复用 HUD 时重新读取主窗口皮肤。

### 发布和验收

- Host UI 热更工作流从同一提交构建并签名 `renderer.js`、`provider_enhance.js`、`host/enhancement.js`、`host/enhancement.css`，用 `hostUi.version` 与 `minCoreVersion` 表达兼容。`internal/desktop/assets/bootstrap.js` 随 Go 二进制发行。更改其契约时先验证老 bootstrap 与新 UI 的兼容范围，再选择对应核心版本与热更门槛。
- 核心内嵌资源从同一源树构建。有效且兼容的热更 `active` 会被优先解析，核验升级时按 `host-ui` 状态和载荷版本确认实际来源，并验证内嵌回退。仅发插件时已有签名 `hostUi` 条目由工作流保留。
- `internal/desktop/assets/renderer.js` 是受跟踪构建产物。运行生产构建前记录工作区状态，从源更新并核对产物，避免覆盖其他会话的生成结果。前端改动同时用隔离 Kimi Code 实机核验对应 host surface 和邻近流程。

```sh
(cd web && npm run typecheck && npm test && npm run build:renderer && npm run build:host && npm run build:sdk)
sh scripts/embed_webassets.sh
```

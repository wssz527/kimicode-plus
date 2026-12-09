# 注入式前端与插件宿主

本目录生产入口只有下表三条。修改前先从入口沿 imports 找到目标，提高 UI 或插件的能力需要与 [核心所有者](../internal/AGENTS.md) 交接。独立工作台的遗留源文件仅供兼容追踪和清退。

| 构建命令（在 `web/`） | 入口 | 产物与消费者 |
| --- | --- | --- |
| `npm run build:renderer` | `vite.renderer.config.ts` → `src/host/index.ts` 的 `installNativeRenderer` | `../internal/desktop/assets/renderer.js`。Go `inject.go` 内嵌，由 bootstrap 装载。输出是单文件，构建检查顶层 import/export 和函数形状 |
| `npm run build:host` | `vite.host.config.ts` → `src/host-entry.tsx` 的 `mountSurface` 及运行时导出 | `dist-host/enhancement.js`、`dist-host/enhancement.css`。`../scripts/embed_webassets.sh` 拷贝到 `../internal/webassets/dist/host/` 并生成核心状态根页 |
| `npm run build:sdk` | `tsconfig.sdk.json` → `src/plugin-sdk/index.ts`、`src/plugin-sdk/redact.ts` | `dist-sdk/index.d.ts`、`dist-sdk/redact.d.ts`，仅声明输出。运行时实现由生产 Host UI 提供 |

`src/host/` 维护 DOM 挂载、宿主桥与插件宿主接线。`src/host-entry.tsx`、`src/components/SettingsSurface.tsx`、`src/components/OfficialSettingsSections.tsx`、`src/components/PluginSettings.tsx`、`src/components/SessionGrid.tsx` 是现役宿主 UI 的查找入口。`src/plugin-runtime/` 管理插件载入、能力桥、沙箱、挂载、事件与 UIKit。`src/plugin-sdk/` 定义公开插件契约。`src/api.ts`、`src/native.ts`、`src/host.ts` 和 `src/lib/` 同时包含共享或历史代码，按下面的生产导入链及实际符号判断。

### 已退役工作台与生产链外文件

使用实际 Vite 配置执行两条不写盘构建，结合入口静态导入、CSS side-effect/`?raw` 与 SDK 的 `tsc --listFilesOnly` 核实。以下列出生产三条入口导入并集之外的全部 26 个受跟踪 `src/` 文件。`index.html` 与 `vite.config.ts` 仍连接旧 `npm run dev`、`npm run build`、`npm run preview`，旧输出为 `web/dist/`，根级生产脚本不使用该输出。

| 用途 | 文件 |
| --- | --- |
| 遗留工作台入口与页面 | `src/main.tsx`、`src/App.tsx`、`src/PairingScreen.tsx`、`src/pages/BrowserPage.tsx`、`src/pages/ChatPage.tsx`、`src/pages/HomePage.tsx`、`src/pages/OverviewPage.tsx`、`src/pages/PluginsPage.tsx`、`src/pages/SettingsPage.tsx`、`src/pages/UsagePage.tsx`、`src/pages/WorkspacePage.tsx` |
| 遗留组件或已断开组件 | `src/components/AccountsSection.tsx`、`src/components/CacheSettings.tsx`、`src/components/ModelSelect.tsx`、`src/components/NativeSettings.tsx`、`src/components/SessionKeepAliveMenu.tsx`、`src/components/UsageImport.tsx` |
| 历史或测试使用的辅助模块 | `src/lib/contract.ts`、`src/lib/importFile.ts`、`src/lib/models.ts`、`src/lib/usage.ts` |
| 遗留或已断开的样式 | `src/styles/app.css`、`src/styles/cache-settings.css`、`src/styles/native-settings.css`、`src/styles/pages.css`、`src/styles/session-keepalive.css` |

`contract.ts`、`models.ts` 和 `usage.ts` 有测试导入。部分旧页面和组件还被 `removed-pages.test.ts`、`settings-hierarchy.test.ts`、`accounts.test.ts`、`cache-settings.test.ts`、`host-ux.test.ts` 读取或抽取源码，清退前先将适用断言迁往真实入口。生产功能禁止写入上表文件。`src/AppShell.tsx` 与 `src/routes.ts` 仍在生产导入图中，回收其独立工作台分支须先核对现有消费者。

生产 CSS 仍包含 `src/styles/base.css`、`components.css`、`host.css`、`theme.css`、`surfaces.css`、`plugin-surfaces.css`、`workbench.css`、`native-settings-surface.css` 和 `src/plugin-runtime/ui/kit.css`。`host-entry.tsx` 的 side-effect imports 包括 `workbench.css`，UIKit 还通过 `?raw` 导出。`web/public/` 由嵌入脚本复制，现有 favicon、字体和许可证也属于发行物。

### 宿主共享 DOM 能力

`installNativeRenderer` 在插件激活前安装两个全局能力。宿主自身（body 结构观察、root 主题属性观察、设置对话框观察、`plugin-runtime/theme-watch.ts` 的主题监听）已全部通过总线消费，不再自建观察器；官方插件的迁移是独立任务（Tweaks 仍自建 3 个 observer、Monitor 1 个，迁移到 `ekdp.sidebar-tidy.v1` 属后续目标态，当前没有任何插件消费该服务）：

- `globalThis[Symbol.for('ekdp.dom-observer.v1')]`：`observe({ target, childList?, subtree?, attributes?, attributeFilter? }, callback)` 返回幂等 dispose。相同 target/options 共享底层 `MutationObserver`，回调接收原生 records。托管判定为「节点自身或任一祖先带 `data-ekdp-managed`」：目标位于托管子树内的记录整体按自写规则静默（宿主写入与嵌套其中的插件节点变更同样过滤，杜绝 ensure 回环）；目标在托管子树外时，纯 managed 新增静默，managed 节点被外部移除照常投递（守护方可感知重建）。无轮询、无空回调，插件卸载必须释放订阅。宿主创建并挂入页面的元素一律经 `markSelfManaged` 打标（`web/tests/host-theme-observer.test.ts` 有源码扫描守卫）。
- `globalThis[Symbol.for('ekdp.sidebar-tidy.v1')]`：`sync(owner, enabled)` 同步注册 owner 并返回幂等 dispose。宿主集中维护安全测量、共享 CSS、`ksb-sidebar-tidy` 和 `data-ekdp-sidebar-tidy-owners`；最后一个 owner 释放时恢复进入服务前的 class/attr。侧栏缺失时只以 body childList（非 subtree）定向等待挂载，侧栏存在时只观察 aside 自身与直接父节点并在重挂时释放旧 target；设计上 Tweaks 使用 `tweaks` owner、Monitor 使用 `monitor` owner（迁移后生效）。

宿主 body 结构观察、root 主题属性观察和设置对话框观察均通过该总线；主题同步从定向观察同步派发，不依赖 rAF、无 promise 队列。payload 携带 `themeEpoch`/`themeSeq`：仅最新 `themeSeq` 的失败会安排 250ms 重试，且重试无条件重发当前快照（不与任何历史快照去重，否则较早请求胜出而最新失败时 HUD 会停在旧主题）；`{stale:true}` 视为未应用。bootstrap 在主窗口每次绑定成功时按 config 下发的单调 `themeEpoch`（bootstrap 自增分配，重载后的新页面 epoch 严格大于旧页面，旧页晚到事件既不会被应用也不会推高基线）重置基线并拒绝更旧的 (epoch, seq)；复用 HUD 读取主窗带 150ms 超时与错误隔离（主窗销毁或卡住不影响 focus 与窗口操作队列，失败保留当前主题），读与写之间以 `latestThemeChange` 守卫；背景色仅接受 `#hex` 与逗号式 `rgb()/rgba()` 且 `setBackgroundColor` 失败不阻断 DOM 主题镜像。bootstrap 在主窗口绑定/重载后主动对齐 HUD，复用 HUD 时重新读取主窗口皮肤。

### 发布和验收

- Host UI 热更工作流从同一提交构建并签名 `renderer.js`、`provider_enhance.js`、`host/enhancement.js`、`host/enhancement.css`，用 `hostUi.version` 与 `minCoreVersion` 表达兼容。`internal/desktop/assets/bootstrap.js` 随 Go 二进制发行。更改其契约时先验证老 bootstrap 与新 UI 的兼容范围，再选择对应核心版本与热更门槛。
- 核心内嵌资源从同一源树构建。有效且兼容的热更 `active` 会被优先解析，核验升级时按 `host-ui` 状态和载荷版本确认实际来源，并验证内嵌回退。仅发插件时已有签名 `hostUi` 条目由工作流保留。
- `internal/desktop/assets/renderer.js` 是受跟踪构建产物。运行生产构建前记录工作区状态，从源更新并核对产物，避免覆盖其他会话的生成结果。前端改动同时用隔离 Kimi Code 实机核验对应 host surface 和邻近流程。

```sh
(cd web && npm run typecheck && npm test && npm run build:renderer && npm run build:host && npm run build:sdk)
sh scripts/embed_webassets.sh
```

# 外观与皮肤构建源树

`kimicode-plus.tweaks` 2.1.1 使用 `apiVersion: 2` 和默认 `inline` 模式，是按需签名安装的官方扩展，支持独立签名热更新。发布包见 [外观与皮肤](../tweaks/AGENTS.md)。本目录与发布包由 Tweaks 所有者维护，目录元数据与内容摘要交由 M10 同步。详见[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)。

## 模块布局

| 位置 | 职责 |
| --- | --- |
| `src/utils/encoding.js` | 共享 UTF-8 / Base64 / Base64URL 编解码与字节格式化 |
| `src/utils/dom.js` | 共享安全 DOM 查询、声明式元素构建、CSS 变量读写、剪贴板与下载辅助 |
| `src/model/contrast.js` | Hex 校验、LUT 查表 sRGB 相对亮度、WCAG 2.1 对比度、前景选色、明度保底与混色辅助 |
| `src/model/palette.js` | 五套原有强调色预设与自定义强调色 WCAG AA 色板生成（含缓存） |
| `src/model/css-plan.js` | 10 项微调配置归一化、`density`/`compactDensity` 优先级裁决与记忆化组合样式表编排 |
| `src/model/skin-schema.js` | 皮肤清单元数据 v1、情绪色板预设、种子色派生及 `kimi-skin-v1:` / `codex-theme-v1:` / VS Code JSONC / Base16 / Base24 全格式解析与 AI 造皮提示词 |
| `src/model/skin-presets.js` | 10 套精修内置皮肤（5 套轻量护眼 + 5 套氛围高定） |
| `src/model/css-sanitizer.js` | 高级自定义 CSS 静态清洗（记忆化缓存、拦截 `@import`/脚本/外链、解析 `asset://`、括号配平）与防锁死护栏 |
| `src/model/skin-css.js` | 双轨样式编译器：冷路径结构样式表 LRU 缓存 + 热路径 `--ekds-*` 变量表（滚动容器严禁 `backdrop-filter`） |
| `src/model/zip-writer.js` | 零依赖标准 STORE ZIP 编码器，用于导出 `.kimi-skin.zip` |
| `src/services/settings-store.js` | 原 10 项微调读写、原子 `skin.state` 与分键 `skin.pack.<id>` 持久化、`storage` 事件过滤 |
| `src/services/host-style.js` | 样式节点重建校验、O(1) 引用缓存语义锚点、热变量 diff 写入与零残留清理；侧栏整理只消费宿主 `ekdp.sidebar-tidy.v1` |
| `src/services/host-observer.js` | 复用宿主 `ekdp.dom-observer.v1` 单总线（唯一 DOM 观察通道，无本地 MutationObserver 降级）、可见/聚焦门控与粒子停帧 |
| `src/services/image-palette.js` | 本地 Canvas 像素量化取色与明暗判定，实现「一图生皮」 |
| `src/services/blob-assets.js` | `storage:blob` 素材上传、`blob:` URL 引用计数缓存与按需回收、`.kimi-skin.zip` 导入回滚与打包导出、孤儿清理 |
| `src/services/sound-engine.js` | Web Audio 合成提示音（复古 2009 / 柔和风铃）与自定义音频播放 |
| `src/state/activation.js` | 统一激活状态机、rAF 热变量调度、宿主总线锚点观察、可见/聚焦门控、单调序号并发防竞态与零残留卸载 |
| `src/ui/settings-preview.js` | 原设置页并排对比预览与「打开皮肤工坊」快捷条 |
| `src/ui/controls.js` | 工作室与排版抽屉复用的表单控件辅助 |
| `src/ui/skin-thumb.js`、`src/services/thumbnails.js` | 就地更新皮肤缩略图，限制本地壁纸缩略图解码并发 |
| `src/ui/edit-history.js`、`src/ui/skin-compare.js`、`src/model/readability.js` | 编辑历史、同场景双皮肤比较和可读性检查 |
| `prototype/` | 3.0 独立体验原型，使用示例对话和本地画布，不写正式皮肤配置，不进入 2.1 发行包 |
| `src/ui/studio-panel.js` | 右侧面板「外观与皮肤」壳层（紧凑顶栏、视图路由、整页拖放与提示条） |
| `src/ui/views/{gallery,studio,import,layout}-view.js` | 持久化 DOM 子视图：换肤画廊 / 三步皮肤工作室 / 导入与共创 / 阅读与排版抽屉 |
| `src/ui/floating-layer.js` | 背景壁纸容器、有界纯 CSS 粒子动效层（零 `<canvas>`）、8 粒子独立落雪、立绘挂件与可折叠快捷换肤钮（事件驱动跟随面板，无全子树观察器） |
| `src/styles/{density,typography,preview,studio,floating}.css` | 局部作用域样式表 |
| `src/entry/renderer.js` | 打包入口，导出 `activate`、`renderSettings` 及全部纯规则辅助函数 |
| `build/bundle.mjs` | 兼容入口；复用 `plugins/build/` 的共享 esbuild 构建，原子输出自包含 `plugins/tweaks/renderer.js` 并支持 `--check` 逐字节校验 |

## 运行契约与不变量

- 声明能力为 `["ui:settings", "ui:entry", "ui:right-panel", "ui:floating", "sessions:read", "storage", "storage:blob", "commands"]`，`minCoreVersion: "0.2.23"`，零核心业务改动。
- `official` 皮肤 + 全默认微调配置下，`style[data-ekdp-tweaks="1"]` 的 `textContent === ""`，不挂载壁纸底图与语义锚点属性；样式节点故意不带 `data-ekdp-managed`，外部移除经总线移除通知驱动自愈重挂，且头部守护会把自身节点重排到宿主 `style[data-ekd-kit-styles]` 之后（只移动自己的节点，保证皮肤 token 级联优先，宿主 UIKit 重建后自愈）。样式节点、壁纸底图、落雪层与根元素均带页面级单调递增的实例所有权标记（`data-ekdp-tweaks-owner` / `data-ekdp-tweaks-root-owner`，跨 Blob URL 模块加载绝对不碰撞），旧实例延迟 `dispose` 或迟到回调不得移除或覆盖新实例资源；宿主重挂载交接时暂留有效皮肤、壁纸与落雪直至新实例读库就绪后原子接管/替换（附 6 秒有界兜底清理，等待读库期间主题切换仅暂存不覆写），存储读取失败时保留上次有效皮肤与持久化自定义皮肤索引并有限退避重试。语义区分：`resetToOfficial` 清理皮肤样式、壁纸、皮肤热变量与根属性，独立开启的输入框落雪按偏好保留；显式停用插件 / 非重挂载交接的 `dispose` 必须零残留清理全部样式、壁纸、落雪特效、属性、观察器、定时器、rAF、音频上下文与 `blob:` URL。
- 侧栏整理由宿主 `ekdp.sidebar-tidy.v1` 统一维护 `ksb-sidebar-tidy` / `data-ekdp-sidebar-tidy-owners` 及其样式层，Tweaks 只注册 `tweaks` owner，不再输出侧栏 CSS；服务缺失显式诊断且注册可重试；悬浮层 `z-index: 9010` 始终位于桌面宠物 `9300` 下方。
- 非官方皮肤不覆写官方 `#app` 的 `position`/`inset`；`data-ekdp-window-active` 仅表示「可见且聚焦」，`data-ekdp-motion-frozen` 统一冻结动画（文档隐藏、窗口失焦、减少动态/省电、电量 ≤20% 未充电；Battery 与偏好变化事件动态更新，减少动态/saveData 运行时切换实时跟随并即时恢复）——静态环境层（scanlines/aurora/sticker）冻结时保持渲染，粒子/雪层按既定隐藏停帧，环境层无任何 visibility/display 隐藏规则。独立落雪默认关闭，仅用户显式启用后挂载（官方皮肤下同样生效），且为输入框卡片内的局部效果层，不用 body 级全屏层。
- 全部 DOM 观察走宿主 `ekdp.dom-observer.v1` 单一总线并统一 `data-ekdp-managed` 过滤；快捷换肤钮经指针按下、焦点、`ekd:dismiss-popovers` 与窗口尺寸变化事件驱动跟随面板（插件自持已观察面板集合并真实退订），不挂全子树观察器。需与提供该总线的 Host UI 同轮发布。

- 仅 macOS 毛玻璃触发额外的粒子冻结保护。输入框落雪为 8 颗 3–6 px 的雪花，热更接管旧节点时同步尺寸和透明度，氛围雪按强度分档，最多 60 颗。

## 构建与独立验证

```sh
node plugins/tweaks-src/build/bundle.mjs
node plugins/tweaks-src/build/bundle.mjs --check
go test ./plugins -run '^TestOfficialCatalogMatchesCurrentPluginPackages$' -count=1
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-tweaks-v2.test.js && node --test --test-name-pattern='^tweaks ' .test-build/web/tests/plugin-pet-relay-cockpit.test.js)
```

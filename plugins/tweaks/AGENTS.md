# 外观与皮肤维护交接

## 画廊与工作室

`ui/skin-compare.js` 在画廊内用相同对话展示两套配色与壁纸，支持拖动、方向键和 Esc。预览只读，明确应用才调用现有换肤流程。工作室保留当前插件实例内的编辑草稿与撤销历史，缩略图和历史引用的素材按现有存储边界管理。

## 身份卡

- `kimicode-plus.tweaks`，外观与皮肤，`2.1.1`。按需签名安装的官方扩展，支持独立热更（零核心改动，`minCoreVersion: 0.2.23`，需与提供共享总线的核心/Host UI 同轮发布）。
- `apiVersion: 2`，`executionMode: inline`（清单缺省），`minCoreVersion: 0.2.23`，`hostVersions: ["1.*"]`。
- 运行时文件为 `plugin.json`、`renderer.js`、`LICENSE`。`renderer` 和 `settings` 共用 `renderer.js`，清单声明 `entries`、`commands` 与兼容旧版 10 项布局微调的 `settingsSchema`。
- 源码位于独立构建源树 [tweaks-src](../tweaks-src/AGENTS.md)，发行 `renderer.js` 由 `node plugins/tweaks-src/build/bundle.mjs` 生成。

## 所有权与禁区

- 维护本目录及独立源树 `plugins/tweaks-src/`。源树、测试与构建脚本放在发行目录外，构建输出为自包含的 `renderer.js`。
- 严禁修改官方 Kimi Code 安装包或侵入核心业务运行时；改版按[五项同步](../AGENTS.md#插件改版的五项同步)交接。
- [`internal/pluginpackage.IsRuntimeFile`](../../internal/pluginpackage/files.go#L8) 排除 `AGENTS.md` 与 `RELEASE_NOTES.md`。两份文档不进入官方 `ContentDigest` 和 ZIP 文件集合。

## 契约与跨层耦合

- 能力为 `ui:settings`、`ui:entry`、`ui:right-panel`、`ui:floating`、`sessions:read`、`storage`、`storage:blob`、`commands`。
- 完整保留原有 10 个布局/排版微调键，另将皮肤元状态原子存于 `skin.state`，每套自定义皮肤按 `skin.pack.<id>` 分键持久化（严格低于 32 KiB 单键上限），图片与音频素材存于 `storage:blob`。
- 宿主样式写入 `document.head` 的 `style[data-ekdp-tweaks="1"]`（冷路径结构样式表记忆化缓存 + 热路径根元素 `--ekds-*` CSS 变量 `rAF` 更新），样式节点、壁纸底图、落雪层与根元素均携带页面级单调递增的实例所有权标记（`data-ekdp-tweaks-owner` / `data-ekdp-tweaks-root-owner`，跨 Blob URL 模块实例不碰撞），延迟释放的旧实例不会删除或覆写新实例接管的节点。宿主重挂载交接期间暂留当前有效皮肤样式、壁纸与输入框落雪直至新实例读库就绪后原子接管/替换（附有界 6 秒兜底清理，读库等待期间主题切换仅暂存不覆写）；存储读取异常时保留上次有效皮肤与持久化自定义皮肤索引并执行有限退避重读，不退回官方默认外观且不丢弃未成功读取的自定义皮肤索引。默认 `official` 皮肤 + 默认微调时输出空串且不注入任何皮肤节点或属性；`resetToOfficial` 安全重置仅清皮肤样式、壁纸与皮肤热变量（独立开启的输入框落雪按偏好保留），而显式停用插件或非重挂载 `dispose` 则零残留清理全部样式、属性、壁纸与落雪特效。非官方皮肤激活时挂载带引用缓存的语义锚点（`data-ekds-region` / `data-ekds-route`，流式输出首行过滤零扫描）、可选壁纸底图节点（`[data-ekdp-skin-backdrop="1"]`）与有界纯 CSS 粒子悬浮层（`z-index: 9010`，位于桌面宠物 `9300` 下方，零 `<canvas>`）。非官方皮肤会关闭官方 vibrancy 表面的实时 `backdrop-filter`，不改官方 `#app` 定位。
- 侧栏整理由宿主 `ekdp.sidebar-tidy.v1` 统一维护 `ksb-sidebar-tidy` 类、owners 属性与整理样式层；Tweaks 与 Monitor 分别只注册 `tweaks` / `monitor` owner，服务缺失时设置页与控制台显式诊断且注册保持可重试。DOM 观察复用 `ekdp.dom-observer.v1` 单一总线（无本地降级，缺失时显式诊断），样式节点不带 managed 标记以便总线移除通知驱动自愈；插件自写节点统一标记 `data-ekdp-managed`；快捷换肤钮事件驱动跟随右侧面板并自持面板集合真实退订。
- 「输入框落雪」为输入框卡片内的局部效果层（雪片悬于卡片上沿 `bottom:calc(100%+2px)`，卡片内绝对定位局部堆叠），不用 body 级全屏层；壁纸底图走 `z-index:-1` 本地堆叠上下文（body 首子节点 + 壁纸激活时透明 body 背景），不依赖官方 `#app` 定位。动画冻结统一由 `data-ekdp-motion-frozen` 表达（隐藏/失焦/减少动态/低电；`data-ekdp-window-active` 仅表示可见且聚焦），偏好（减少动态/saveData）与电量变化实时跟随，静态环境层冻结时保持渲染。
- 皮肤中心采用「单主舞台画廊 + 工作室 / 导入与共创 / 阅读与排版」持久化 DOM 视图，支持整页拖放生皮及 `kimi-skin-v1:`、`.kimi-skin.zip`、`codex-theme-v1:`、VS Code 颜色主题 JSON/JSONC、Base16/Base24 自动识别导入；高级自定义 CSS 经 `sanitizeCustomCss` 静态剥离 `@import`/脚本/远程 `url()` 并追加防锁死规则。

- 仅 macOS 毛玻璃触发额外的粒子冻结保护。输入框落雪为 8 颗 3–6 px 的雪花，热更接管旧节点时同步尺寸和透明度，氛围雪按强度分档，最多 60 颗。

## 构建与独立验证

```sh
node plugins/tweaks-src/build/bundle.mjs
node plugins/tweaks-src/build/bundle.mjs --check
go test ./plugins -run '^TestOfficialCatalogMatchesCurrentPluginPackages$' -count=1
go test ./internal/plugins -run '^TestStorageRequiresTheStorageGrant$' -count=1
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-tweaks-v2.test.js && node --test --test-name-pattern='^tweaks ' .test-build/web/tests/plugin-pet-relay-cockpit.test.js)
```

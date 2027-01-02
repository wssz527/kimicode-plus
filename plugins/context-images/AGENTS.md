# 图片侧边预览维护交接

## 发行和维护

- `kimicode-plus.context-images` 版本 `1.0.6`，从核心 0.2.39 起默认内嵌，首次释放启用，保留已有停用和卸载选择。旧核心或卸载后可通过签名通道「安装并启用」，支持独立热更。本地安装需要明确同意高权限，默认 `DISABLED`，由用户手动开启。`apiVersion: 2`（默认 `inline` 执行），`activationEvents: ["onStartup"]`（确保进入签名清单 `extendedPlugins` 段），`minCoreVersion: 0.2.37`，`hostVersions: ["1.*"]`。
- 运行时包只含 `plugin.json`、`renderer.js`、`LICENSE`。源码在 `plugins/context-images-src/`，修改后运行 `node plugins/context-images-src/build/bundle.mjs` 生成单文件 ESM，`--check` 逐字节核对。
- 目录元数据和运行时摘要由核心所有者按 `plugins/AGENTS.md` 的五项同步维护（`catalog.go`、历史摘要、`web/src/lib/pluginCatalog.ts`）。

## 宿主与接口契约

- 只申请 v2 高权限 `sessions:media`。`sessions.contextMedia` 分页获取工具图片引用和回合索引，`sessions.mediaImage` 获取缩略图或原图。两个动作由 `internal/desktop/context_images.go` 实现，核心 `internal/plugins/capability.go` 与宿主 `web/src/plugin-runtime/bridge.ts` 统一检查。旧本地候选的 `sessions:read` 授权须经用户重新确认图片权限。
- `.ekd-side-strip` 随原生 Chat 正常排版。组折叠时挂在 `.ar-top` 内，与包裹 `.ar-head` 按钮的 `.ui-tip` 并列。展开后各自挂在 `.tool-line > .tl-head` 内。标题自身是按钮时放在标题旁边，避免按钮嵌套。原生标题高 20 px，条带按可用宽度收缩。只有悬停卡和错误提示挂在 `body` 的 `.ekd-ctx-float-root` 下。会话来自 `ctx.activeSessionId()`，切换或回到主页时清理旧会话条带、悬停、插件打开的原生预览与排队请求。
- `ar:<turnId>:<historyKey>` 标识折叠组，`row:<blockKey>` 标识工具行。同一回合存在多个助手段时，后续段使用 `ar:<turnId>@<origin>:<historyKey>`，前段在下一起点处截止。原生 `data-turn-id` 可指向 KAP 中该回复的首项，`activity-run-N` 与相邻 `text-N` 从该项计算偏移。独立用户行的 `data-turn-id` 不计入助手段。缺少首项 ID 时，跳过开头的 `user_message` 推算起点。如果整个回复块使用用户项 ID，首个块从 0 编号时以助手首项为起点，其余沿用旧版用户项偏移。每排最多五个缩略图，第五格显示包含该格的剩余张数。
- 原生 Chat 可把多个连续通知回合放在同一个 `.block-list` 内，`notification-N` 自身占一项。折叠组从明确的回复锚点按 `ordinal` 连续计数，跨过仅含通知的回合，定位后只收集目标回合内本组的工具图。遇到缺失或重复序号、独立回复、用户提问即停止。展开某组的工具项不能覆盖整段的明确锚点。
- 出现新工具行时缩短空闲刷新间隔。列表读取失败从 1.5 秒开始退避，最多 60 秒。收到 `PLUGIN_CAPABILITY_DENIED` 后本次激活停止请求列表。分页和刷新仅允许当前会话的响应更新重试状态。
- 仅追加插件自有节点，使用 `data-ekdp-managed`、`data-ekdp-owned` 和 `data-ekdp-chat-only` 标记。通过 `ekdp.dom-observer.v1` 订阅当前 `.chat` 的工具与分组结构变化及宿主弹窗状态，弹窗期间隐藏条带并保留行高。宿主重绘后复用条带，停用时清理全部插件节点、样式、订阅、事件监听、定时器、待执行帧；原图请求及 Blob URL 由官方预览管理。
- 原生优先：工具名匹配 `Read` / `ReadMedia(File)` 或 `mcp__desktop_browser__run`，只有已显示唯一解码完成的对应原生图片时才隐藏该行侧边条（收起动画未结束时短暂保持隐藏）；官方从不显示图片的工具（如 `kimi-cu`）保持显示侧边条。
- 条带拦截指针、鼠标及键盘事件冒泡，防止误触行折叠。结构变化、外部删除条带、开合点击和内容区过渡结束合并到单帧同步。行内缩略图由原生布局处理滚动和窗口宽度变化。悬停卡等待或显示期间临时监听滚动以关闭预览。页面隐藏时暂停周期扫描，空闲时放慢媒体列表刷新。

## 独立验证

```sh
node plugins/context-images-src/build/bundle.mjs
node plugins/context-images-src/build/bundle.mjs --check
(cd web && npm run test:build && node --test .test-build/web/tests/context-images-plugin.test.js)
```

- 大图交给官方已挂载 ConversationPane 的 onOpenMedia；每次点击先经现有 sessions.contextMedia 的单页能力检查，复核会话、引用和唯一已挂载 pane 后才递交对应会话内的 fileId/sessionId 或允许的内联栅格 data URL，不递交缩略图为 originImg。宿主接口变动时明确提示，不启用第二套查看器。切换会话/停用仅按私有标记关闭本插件打开的原生预览。

# 方案规划维护交接

## 身份与发布

- `kimicode-plus.planner`，方案规划，`1.0.16`。按需签名安装，支持独立热更，沿用签名清单 `plugins` 分段。
- `apiVersion: 2`，inline，`minCoreVersion: 0.2.38`，`hostVersions: ["1.*"]`。运行时包包含 `plugin.json`、`renderer.js`、`LICENSE`。`entry.renderer` 指向 `renderer.js`。
- 维持默认启动激活（不声明非 `onStartup` 的 `activationEvents`），避免 `v0.2.15` 核心热更新在右栏未展开时停留在 `pending_activation` 阻塞后续更新；待核心将懒激活与热更新确认解耦后再启用按入口/槽位懒加载。入口由 `activate` 注册。
- 维护本发行包及 `plugins/planner-src/`。核心目录、Host UI、其他插件由各自所有者维护。改版按[五项同步](../AGENTS.md#插件改版的五项同步)交接。`AGENTS.md` 和 `RELEASE_NOTES.md` 不参与运行时内容摘要。

## 接口

- 能力为 `ui:entry`、`ui:right-panel`、`ui:layout`、`browser:view`、`planner:run`、`handoff`、`models:read`、`sessions:read`、`commands`、`storage`。没有注册命令。打开交接会话优先使用已发布的 `multiSession.open`，否则使用 `sessions.open`。
- 本地规划监听 `planner:<threadId>`，发起生成前确认最新 `preset`、工具权限、只读选项和可选的 `options.effort`。显式思考程度仅作用于本地规划线程，首次发送携带已确认的配置修订号。模型配置或账号变化时刷新可用选项；额度等待时可单独解除等待再改选。BrowserView 保留 `planner-web` ID，在面板重挂载时复用视图，停用时释放。Windows 等宿主按 `platformLimitations` 降级至本地或粘贴导入。
- 持久化使用 `planner.sites`、`planner.lastWebUrl`、`planner.source`、`planner.settings`、`planner.drafts.local`、`planner.drafts.web`。旧 `planner.drafts` 在新值读回验证后删除。两个草稿各限制为 JSON 的 28,000 UTF-8 字节，原始输入留在本次面板供继续编辑。

## 源树

- `model/` 包含 Markdown 块解析与缓存、权限预设、会话摘要和交接载荷。
- `services/` 包含网页适配脚本、原生视图同步与核心规划和会话调用。
- `state/` 管理本地线程和配置队列、临时归纳线程、草稿迁移和串行保存。
- `ui/` 包含网页来源、本地消息和编辑器、交接预览。DOM 以挂载点的 `ownerDocument` 为准，样式位于 `styles/planner.css`，入口在 `entry/renderer.js` 装配。

## 独立验证

```sh
node plugins/planner-src/build/bundle.mjs
node plugins/planner-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-planner-v2.test.js .test-build/web/tests/planner-plugin.test.js .test-build/web/tests/coscreen-native-ui.test.js .test-build/web/tests/entry-mount.test.js .test-build/web/tests/plugin-w1d-fixes.test.js .test-build/web/tests/ux-polish.test.js)
go test ./internal/plugins ./internal/chat -run 'Test(BundledPlanner|Planner)' -count=1
```

## 1.0.16 维护要点

网页与本地方案预览可导出 Markdown，仅包含当前编辑的交接正文。保留草稿、历史和原有交接入口。由用户直接激活下载链接，禁止模拟点击。下载不可用时选中正文并提示手动复制。

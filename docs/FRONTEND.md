# 前端工作台

React + TypeScript + Vite 提供官方宿主内的原生 surface。发布时 `scripts/build.sh` 依次执行 `build:renderer`、`build:host` 与 `build:sdk` 三条构建，`scripts/embed_webassets.sh` 将宿主 ES 模块复制到 `internal/webassets/dist` 后由 `go:embed` 内嵌。运行不需要 Node 或第二套业务核心；Electron/Chromium 能力来自官方宿主。

## 目录

```
web/
  src/api.ts            /enhance/v1 客户端、认证与错误归一
  src/auth.tsx          配对状态、内存会话、启动时消费 #pair=
  src/features.ts       凭据保险库核心请求
  src/native.ts         原生 Host、按 scope 共享事件通道（含微任务合并与新增作用域即时补齐）、Core transport
  src/host/             DOM 挂载、宿主桥、插件宿主接线与槽位引擎；index.ts 提供 installNativeRenderer
  src/host-entry.tsx    mountSurface 与运行时导出
  src/components/Surfaces.tsx 共享 bootstrap 与 PageError
  src/components/SettingsSurface.tsx 「KimiCode+」状态/诊断标签页、核心更新与凭据保险库，探针回落插槽
  src/components/OfficialSettingsSections.tsx 官方「插件」页内的 KimiCode+ 分段与回落提示
  src/components/PluginSettings.tsx 插件列表、详情、启停安装与会话并排
  src/components/PluginCredentials.tsx 插件申请凭据的添加、替换与删除面板（不回显明文）
  src/components/SessionGrid.tsx 最多三个同屏会话，按窗格数恢复本机宽度比例
 src/components/workbench/NativeComposer.tsx 同屏会话输入、附件与发送控制
 src/components/workbench/ApprovalCard.tsx 工具审批、反馈与问答交互
  src/components/workbench/SessionPanes.tsx 会话窗格与输入区
  src/components/workbench/ControlMenu.tsx 窗格头部菜单与模型/权限选择
  src/components/workbench/pieces.tsx 窗格共享的小组件与图标
  src/components/       图标、共享 UI 原语与 Windows 接入状态
  src/plugin-runtime/   插件载入、能力桥、沙箱、挂载、事件与 UIKit
  src/plugin-sdk/       公开插件契约与脱敏规则
  src/lib/              纯函数：嵌入改写、格式化、插件目录、插件凭据规则、更新目标与资源加载
  src/styles/           设计 token、共享组件样式与宿主 surface 样式
  public/fonts/         自托管 Noto Sans SC 子集与 JetBrains Mono 数字子集（OFL）
  tests/                Node --test 用例（tsc 编译后运行）
adapters/
  types.ts              DesktopAdapter / BrowserAdapter / ChatAdapter / Gateway / Credential 接口
  canonical.ts          规范 JSON 与 SHA-256
  synthetic-chat.ts     四个合成站点夹具，extract / prepareDraft / 回读
  synthetic-desktop.ts  合成宿主，意图幂等与 UNKNOWN
  browser.ts            仅生成 HTTPS 外链，rel=noopener noreferrer
```

## 命令

```sh
cd web
npm ci                 # 严格按 package-lock 安装
npm run typecheck      # tsc --noEmit
npm test               # 清理 .test-build 后 tsc 编译并 node --test
npm run build:renderer # vite.renderer.config.ts → ../internal/desktop/assets/renderer.js
npm run build:host     # 输出 web/dist-host 宿主 ES 模块与样式
npm run build:sdk      # tsc -p tsconfig.sdk.json，输出 dist-sdk 声明
```

独立工作台已退役，不再保留 `dev`、`build`、`preview` 脚本或 `web/dist` 产物。

## 认证与安全

- 启动时读取 `location.hash` 的 `#pair=<token>`，**立即** `history.replaceState` 清除地址栏片段，再 `POST /enhance/v1/pair`。
- `sessionToken` 只保存在 `api.ts` 的模块级变量中；不写 localStorage / sessionStorage / cookie / IndexedDB。
- 刷新或关闭页面即丢失会话，需要重新粘贴 `runtime.json` 中的 `pairingToken`。
- 所有请求带 `Authorization: Bearer`、`credentials: omit`、`cache: no-store`、`referrerPolicy: no-referrer`。
- 401 自动清除内存会话并回到未配对状态。
- 核心要求写请求 `Content-Type: application/json`；聊天发送另需 `Idempotency-Key`。

## 原生 surface

`mountSurface` 将会话、设置与插件设置三类原生 surface 挂入宿主提供的元素；Monitor 等插件 surface 经插件槽位挂载。`createNativeHost` 通过主进程 loopback RPC 调用真实动作，`events.poll` 按 session/规划 scope 分发更新；`createCoreTransport` 将 Core 请求交给主进程 `core.fetch`，不向 renderer 暴露 Bearer token。设置窗口由 AuthProvider 包裹，但已安装 transport 时不需要再次手工配对。

原生功能边界：统一规划入口默认网页，来源、地址与配置放菜单；本地规划有流式、停止、预设、工具审批和交接，网页只提取增强自建页面的选区/正文并交接 Code，不是网站内自动聊天。菜单、设置及会话选择弹层出现时隐藏网页子视图。多会话最多三个，同一入口逐次追加。主窗格跟随官方侧栏，已显示会话交换位置。`SessionInputProvider` 按会话保存草稿、模型、权限、发送模式、思考和待发附件，本机存储按两窗格或三窗格恢复比例。`NativeComposer` 的同一个 36 px 按钮切换发送与停止。附件可通过文件选择、拖入或粘贴添加，每条消息最多 16 个附件。无本机路径的剪贴板图片以内联方式发送，合计上限 1 MiB。

宿主将 `--radius-composer`、`--color-composer-*` 和分割线变量桥接到影子树。缺少圆角变量时使用 32 px 回退值，并在 `dom.composer_style` 显示降级诊断。官方头部尺寸由 `ResizeObserver` 跟踪。消息按回合显示流式思考和结构化工具状态及输入输出。代码块支持复制和自动换行。距底小于 80 px 时新消息会跟随到底部，向上阅读时可通过「回到底部」恢复跟随。

同屏通过 `session.send` 的 `clientMessageId` 去重，同一发送意图重试时复用标识。核心以会话 ID 和消息标识为键，通过两分钟内存窗口复用已接收或送达状态不明的结果。审批卡接受可选反馈，未知自定义选项须明确选择允许或拒绝，问答卡按问题 ID 提交 `answers`。

设置不再使用单层 5 项列表加子页返回，改为官方原生标签归位：官方「账户」页的多账号列表与切换由 accounts 插件提供（钥匙串可用时直接显示免密解锁状态，宿主保留探针失效时的回落插槽区）；官方「模型供应商」模型行由 `internal/desktop/assets/provider_enhance.js` 提供同排「能力与限制」按钮、行内展开抽屉与原地批量配置；官方「智能体与会话」页的子代理模型池、子代理时限、单轮步数上限与权限规则由 agent-config 插件提供；实验室页注入已退役，会话并排归入官方「插件」页的 KimiCode+ 分段；官方「插件」页新增 KimiCode+ 分段承载增强插件的安装、启停与授权（宿主同步采用有界激活等待避免单个慢速/挂起插件阻塞其余插件开关，`loadPluginAsset` 与核心资产接口按 `version`/`updatedAt`/`capabilities` 强绑定修订并在导入与缓存前 fail-closed 核验，`mountPluginSettings` 按面板所展示的目标修订等待同步与激活、遇 `PLUGIN_REVISION_MISMATCH` 自动重同步并有限重试且响应 `AbortSignal` 取消）；「缓存与用量」标签页由 cache-guard 插件按 `cache` 设置插槽提供缓存、保活、压缩与实际用量；「KimiCode+」标签页由 `SettingsSurface.tsx` 提供状态与诊断、功能归位索引，以及任一官方页探针失效时的回落小节。凭据增改删嵌入申请该凭据的插件详情页（`PluginCredentials.tsx`）。浏览器权限复用已有 `Toggle`。opaque origin 的请求 ID 使用随机回退；缓存、布局、权限、供应商能力补齐和子代理模型池的实机流程已通过。

原生视觉沿用官方右侧面板、主聊天区和侧栏结构，不再使用常驻工作台外壳、会话选择栏、空闲状态带或多会话常驻底部恢复栏。renderer 通过容器属性与 CSS 持续隐藏 Vue 动态重建的官方子节点，原生工具/标签切换时释放。插件 `ui:entry` 同时注入官方“会话信息 → 可打开”、右侧空白面板列表与 `+` `browser-overlay` 菜单，`ui:sidebar-nav` 注入左侧栏“新建会话”下方；`Monitor`（`plugins/monitor/`）按上游桌面客户端版复刻模块化面板、Rive 蓝球形象与三区拖拽，并展示 Kimi Code 额度、加油包与外部供应商余额。自动化总开关与额度恢复自动继续策略统一位于「缓存与用量」，三项均默认关闭。

## 关键交互

**供应商模型能力（原生增强）**。在官方「模型供应商」中，官方 1.8.0+ 四列模型表直接适配每行「高级」小弹窗并在弹窗内补齐扩展能力面板，旧版表格点击模型行同排的「能力与限制」按钮原地展开行内抽屉。图片、视频和工具通过胶囊选项多选。思考模式分为关闭、可切换和始终思考，可切换模式提供自适应思考开关，支持的强度可多选，已有自定义能力可见并随配置保留。上下文与最大输出均支持整数、K、M 与快捷档位预设，最大输出留空或点「不限制」恢复模型默认值且不能超过上下文。可在行内抽屉或扩展面板中同时修改上下文和输出上限；仅编辑能力时，已保存的上下文保持原值。

- 点击行内抽屉顶部的「填入目录建议」会读取 `models.list` 的同供应商、同模型条目，并在 models.dev 公共目录核对供应商 HTTPS 端点与完整模型 ID，同时支持填入上下文长度、最大输出与能力建议。首次需要公共目录时复用 registry 的固定来源和缓存机制。公共条目缺少 API 地址时，仅使用 registry 对应该供应商的官方预设地址。确认填入的草稿后点击「保存」。
- 点击列表顶部的「按目录补全」可一次对当前供应商下全部（或已勾选的）已保存模型查询 `models.dev`，按单次批量更新回填真实能力、上下文长度与最大输出上限并同步刷新官方上下文输入框。点击「批量配置」选中同一供应商下的已保存模型后，可在工具栏下方原地展开「批量能力模板」抽屉，统一替换所选模型的已知输入、工具和思考配置，同时保留原模型的上下文、最大输出及自定义能力。
- `config.get` 保留配置顺序并移除 API 密钥、OAuth 对象和可携带凭据的自定义头与环境变量。`providers.updateModel` 接收 `{providerId, model, edit}`，`providers.updateModels` 接收 `{providerId, models: [{model, edit}]}`。`edit` 中省略的字段按已保存值合并。`max_output_size: null` 清除显式输出上限；`default_effort` / `off_effort`（snake 或 camelCase）支持写入或传空串清除，`dynamic_tools` 布尔值显式开关 `dynamically_loaded_tools` 能力。官方 1.8.0+ 四列模型表（第 4 列为 `<span class="pmt-actions">` 高级/删除按钮）下，`model-config` 不再扩列或插行内控件，改在官方「高级」小弹窗（`.ui-dialog.pmad-panel`）内注入扩展面板补齐思考模式、思考等级、默认/关闭思考强度与目录推荐；已保存模型经 `providers.updateModel` 落库后重放官方「确定」同步行内存，未保存模型写入共享 pending 草稿（`ekd.providerPendingModels`）随外层表单 PUT/POST 合并，外层合并时保留 `opening` 原始快照以防后端把未改字段回退为数据库旧值。批量更新会先验证所有目标，经一次官方写入后逐项读回。只有核对通过才提示保存成功。Kimi Code 1.4.3+ 与 1.5.0+ 的官方表单全量提交模型配置，可能清除输出上限或覆盖检查器刚保存的能力；1.5.0+ 的「添加供应商」目录导入（`POST /api/v1/providers:import_catalog`）后还会紧跟一次覆盖 `PUT /api/v1/providers/{id}`。需要同时调整上下文与输出时，在检查器中一并保存；检查器修改上下文会同步更新当前打开的官方表单输入框。表单挂载时增强层同步从官方 Pinia 内存配置捕获打开快照并记录当时的官方服务 Origin，仅拦截无子路径且匹配当前官方 API Origin 的 `PUT /api/v1/providers/{id}`（对目录导入后紧随的非编辑态覆盖 `PUT` 额外以 `preserveCatalogImport: true` 保留导入的扩展字段及缺省的 `base_url` / `default_model`）；若打开后连接的官方服务实例发生漂移则直接返回 409 冲突中止保存，否则附带 `expectedOrigin` 经后端 `providers.saveOfficialForm` 校验 Origin 并在同一 `providerModelsMu` 锁内读取最新权威配置、区分官方 `$J` 省略字段与显式编辑后原子合并写回（KimiCode+ 检查器与官方表单的并发保存严格串行；绕过 KimiCode+ 直接外部改写配置文件则遵循后写生效），`max_context_size` 低于已存 `max_output_size` 时自动省略超限输出上限。Fetch `AbortSignal` 经增强层、宿主桥接与主进程端到端透传：若在后端派发官方 `PUT` 之前（含等待保存锁期间）中止，请求直接按标准 Fetch 规范 reject `AbortError` 且不会写入后端；若官方守护进程已收到 `PUT` 后才中止，客户端立即停止等待并 reject `AbortError`（不刷新打开快照），但守护进程仍可能完成该次写入。若后端保存或合并失败，增强层中止本次提交并返回错误信封提示重试，绝不回退旧快照或降级直发未合并的 `PUT`。进入设置子页（`.settings-subpage`，如全局 `AGENTS.md` 或字体子页）时，宿主渲染层自动收起主页注入小节并在返回后按原官方小节位置恢复。

官方设置 1.8.0+ 已原生提供子智能体模型配置，`agent-config` 1.0.5+ 移除重复的子代理模型池，只保留危险命令权限规则与子代理超时/单轮步数上限（写入 `agent-pool.json` 的 `timeout_ms`、`max_steps_per_turn`，不改动 `entries`、`defaultModel` 或 `secondary_model`）；子代理模型仍由官方设置或 Profiles 维护对象结构（含 `effort` 等扩展字段）保存。

## 适配器边界

`adapters/types.ts` 保留五个接口，不实现真实站点抓取、登录态读取或官方任务提交：

- `DesktopAdapter`：状态、会话、提交、核对。合成实现按 intent 幂等，同 intent 不同内容报冲突，UNKNOWN 不重投。
- `BrowserAdapter`：只构造 HTTPS 外链，拒绝凭据、非 HTTPS 与自定义协议。
- `ChatAdapter`：`detect` 永远返回 `UNVERIFIED`；`extract` 只返回选中消息并标记 partial；`prepareDraft` 校验 expectedHash 并回读；附件一律 unavailable。
- `GatewayAdapter` / `CredentialProvider`：余额与凭据描述始终 UNKNOWN / 只描述不暴露。

真实站点选择器、登录态、附件下载与官方 prompt 回执均未验证，相关按钮和文案不声称可用。

## 测试

`npm test` 编译并运行前端用例；实际数量以当前测试输出为准，不在文档里写死。原生 Host 回归另覆盖官方主会话跟随、交换去重、请求与 scope 订阅。覆盖：

- 合同构造：pair body、插件活动列表包装、错误体契约、204 空响应与宿主模式授权失败不脱离 surface
- 模型目录与子代理池：供应商限定与裸模型 ID 归一、重复折叠、缺失项保留、池顺序与读写回、守卫开关与规则读回
- 缓存与账号：策略整数解析与部分归一、保活默认关闭、额度缺失与失败保持 unknown、忙碌会话强查与排队切号
- 会话监视：订阅引用计数与释放、拒绝保留历史、失败回退 session.view
- 适配器：规范 JSON、SHA-256、detect/extract/partial、草稿 expectedHash 与回读、意图幂等与 UNKNOWN、外链安全属性
- 退役边界：独立工作台与管理窗口不再存在，退役管理、任务桥与聊天 API 不再注册，子代理池经 agent-config 插件读取官方目录

独立桌面 1280×720 的历史截图与窄屏检查只覆盖旧管理页。`../work/ekd-final-integration/` 下的脚本记录的是设置归位之前的层级：`verify-review-fixes.mjs` 检查动态容器、官方侧栏跟随、追加同屏、深浅/窄窗、当时的单层设置与 Monitor；`verify-settings-flow.mjs` 检查布局/权限保存恢复及模型目录；规划、多会话、网页、附件和手动恢复各有独立业务脚本。原生标签归位（账户、智能体与会话、实验室、插件页 KimiCode+ 分段、缓存与用量、KimiCode+ 诊断页）以及顶栏更新胶囊、账号切号与 KCT 译文样式在 v0.2.8 发布前逐页复核，结果记录在 `docs/VALIDATION.md`。网页使用真实子视图截图和坐标核对；附件 KAP 发送是真实调用，但系统选择窗口使用确定性返回值，未 GUI 点选。主 WebContents 不能捕获子 WebContentsView，当前录屏权限也未取得完整窗口合成截图；因此这里不宣称已有完整窗口级截图。

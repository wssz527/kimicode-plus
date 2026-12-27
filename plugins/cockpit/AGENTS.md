# 任务总览交接

`kimicode-plus.cockpit` · `1.1.0` · API v2 inline · 最低核心 `0.2.36`。官方按需签名安装，支持独立热更。发布包包含 `plugin.json`、`LICENSE` 和生成的 `renderer.js`，发布说明与本指南不进入运行时摘要。

## 维护入口

| 目录 | 职责 |
| --- | --- |
| [`../cockpit-src/src/model/`](../cockpit-src/src/model/) | 会话、任务进展、审批、Guard 告警归类，`stall-policy.js` 在两插件构建时内联 |
| [`../cockpit-src/src/services/`](../cockpit-src/src/services/) | 任务与会话 RPC、回合与活动归因、HUD 测量、设置和存储 |
| [`../cockpit-src/src/state/`](../cockpit-src/src/state/) | 单飞刷新、带序列的任务事件、按键更新和挂载生命周期 |
| [`../cockpit-src/src/ui/`](../cockpit-src/src/ui/) | 主区/右栏、悬浮窗、HUD、卡片和空态 |
| [`../cockpit-src/src/styles/cockpit.css`](../cockpit-src/src/styles/cockpit.css) | 宿主主题和不同尺寸的视图样式 |
| [`../cockpit-src/src/entry/renderer.js`](../cockpit-src/src/entry/renderer.js) | SDK 装配、挂载、命令与释放 |

编辑源文件后从仓库根目录重新生成并核对发布包。构建复用 `web/` 的 esbuild，产物由宿主以 Blob URL 动态加载。Guard 告警与设置使用现有公开契约，核心、其他插件及共享测试由相应所有者维护。[发布与摘要交接](../AGENTS.md#插件改版的五项同步)

```sh
node plugins/cockpit-src/build/bundle.mjs
node plugins/cockpit-src/build/bundle.mjs --check
(cd web && npm run test:build && node --test --test-timeout=20000 .test-build/web/tests/plugin-cockpit-*.test.js .test-build/web/tests/plugin-pet-relay-cockpit.test.js)
```

## 兼容契约

- `automation:hold` 是单独的高权限，仅开放 `automation.holds` 与 `automation.hold.set`。主区与右栏按会话立即暂停一小时，提前恢复需确认。写入带 `expectedRevision`，冲突后刷新，等待用户再次操作。HUD 和悬浮小窗无接管操作。接管不终止当前任务，也不限制手动输入。
- `model/away-summary.js` 仅比较本次激活内两份可信快照。断网、局部失败和过时回读保留原基线。仅列新增且仍有效的审批、异常与疑似停滞，最多展示五条。
- `model/verification.js` 在构建时复用 Ledger 的命令归类和回执判定。只展示当前主会话回合的命令结论，禁止以聊天文案、其他代理或截断结果判定通过。回执不含命令、输出和路径。
- `sessions.list/view/open/approve/abort`、`tasks.list/stop` 和 `activity` 继续沿用既有能力。旧核心缺任务级进展时降级为中性运行状态。
- 主窗口注册 `kimicode-plus.cockpit.open`、`kimicode-plus.cockpit.toggleHud`、`kimicode-plus.cockpit.receiveGuardAlerts`，按需调用 `kimicode-plus.guard.alertSnapshot` 与 `kimicode-plus.guard.open`。Guard 按会话、所属代理（缺省 main）、任务和相容执行证据配对。命令仍使用 v1，HUD v2 快照保留连续代次。回执仅覆盖当前可见、实例和代次相符的告警。已归档、忽略或暂缓的项不代签。核对旧配对时检查同代理同任务的全部本地执行，包括没有报错的活动任务。
- 保留 `stallMinutes`、`pollSeconds`、`hudAutoShow` 及 HUD 四个原有存储键。新增 `subagentStallMinutes`。`cockpit.hudGuardAlerts` 读取旧快照结构，新快照使用时间和会话存活过滤并限制为 24 KiB。
- HUD 保留紧凑模式的 40px、旧核心的 84px、四卡视口、主题同步和 `plugins-ekd` 设置入口。收起时保留展开和关闭两个非拖拽按钮。三组和四组计数的请求宽度分别从 272px 和 324px 起算，每多一位增加 7px，最多 376px。断连时请求 208px。
- 提示条关闭时同时清除操作反馈和当前同步错误。同一错误在本次激活期间保持静默，错误改变或同步成功后重新计入。异常会话只根据回合与状态证据重新归类。
- `model/task-failure.js` 的 `normalizeTaskInstance`/`taskInstanceKey` 是唯一的实例字段清洗与实例键入口（行 key、忽略/隐藏 key、停止确认 key 共用；`taskSlot` 仅作同任务跨帧合并槽位）。仅确定结束的一般后台报错纳入简单 20 分钟 TTL：可靠 `endedAt` 优先，缺失时使用统一隐藏 store 内的内存首次观测时间。结束早于开始、仍在运行、状态冲突、审批/等待中的项不自动到期隐藏，也不永久忽略（只允许暂缓 15 分钟）。不再按后续主回合进展提前隐藏。匿名任务收到有效运行重跑帧时重置其内存首见与自动到期记录；新 `runId` 或新 `startedAt` 属于新实例正常重报。
- `state/ignored-issues.js` 只导出一个 `createIssueHiddenStore`：一张内存表、单一存储键 `cockpit:ignoredIssues:v1`，隐藏记录核心为 `{ instanceKey, hiddenUntilMs }`（`0` 表示长期隐藏，`>0` 表示暂缓截止时刻；自动 TTL 到期写入 `0` 记录）。无独立 `firstSeen` 存储键、独立 store 或独立定时器；过期检查复用 `entry/renderer.js` 的统一 `scheduleExpiryTimer`。序列化上限 128 条且不超过 24 KiB UTF-8。首次补齐的结束时间通过并集合并替换实例键绑定一次，新的开始、运行 ID 或不同结束时间重新提示。审批和 Relay 门禁不提供忽略。
- 跨窗写入只走 `storage.compareAndSet`（最多 3 次冲突重读合并），不做无 CAS 盲写、`storage.set` 降级或 `:hud` 副键；不支持 CAS 时本地先生效并提示一次未同步。读取兼容旧版 `ignored`/`snoozed` 记录并迁移到统一表。销毁后停止一切后续存储写入。隐藏或 `pagehide` 后暂停轮询与排队尾刷，恢复时强刷一次。
- 会话运行、受阻与最近空闲资格在显示过滤前判断，由 `session-classifier.js` 的 `assembleCockpitClassification` 单出口输出 Guard/Relay 合并与可见性过滤后的最终数组供胶囊、角标和列表消费。独立健康后台或主回合可与子任务异常并存。弱 busy 信号不能覆盖等待或受阻事实。Guard 独有的在途阻塞在暂缓后仍排除最近空闲和接力补卡。角标和异常计数使用可见行。仅凭 background 保留的运行卡标明覆盖不足。
- 首刷并行加载列表、设置和快照，按就绪详情合并绘制。新回合同步废止旧视图代次，直接审批和提交复核当前列表、回合与详情证据。停止确认、忙锁和回读使用同一代理、任务及执行身份，提交前重新核对当前可停止行。面板和 HUD 按展示内容、操作状态及审批证据引用逐行复用，普通详情按动画帧合并，审批变化立即发布。标题与模型仅在详情新鲜或列表缺值时使用详情回填。高度缓存保留宽度落定复测和一次限高重试。切换打开目标取消旧请求，按序号释放锁。
- 手动关窗立即记下 `cockpit.floatingHudOpen=false`，取消本次重试和自动打开，手动重开后恢复自动行为。保留用户的 `hudAutoShow` 设置，卸载、系统关窗与初始化失败不清除偏好。主窗只可使用 HUD 关闭接口。子窗优先通过 `ctx.window.close()` 关闭自身，读到偏好从真变为假时也会自关，忽略启动时残留的假值。

## 1.1.0 维护要点

主区和右栏可将任务与当前会话并排打开，沿用宿主开关和三栏上限。提示同目录会话当前回合有成功编辑记录的重合文件数，不判定 Git 冲突。增加只读权限 `schedule:summary`，仅显示未关联会话的未读失败和跳过数量，详情仍在定时任务中查看。 `sessions.openBeside` 缺失时隐藏按钮，HUD 不读取汇总。

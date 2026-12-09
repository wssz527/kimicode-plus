# 官方插件审计与改造积压

## 目录

- [20 个官方插件全景](#20-个官方插件全景)
- [跨插件治理](#跨插件治理) · [后台任务与子代理](#1-后台任务与子代理停滞判定重构) · [小白引导与价值可见性](#2-全量插件小白易用性与人性化引导规范onboarding--value-visibility) · [存储](#3-32-kib-单值存储治理) · [执行隔离](#4-执行隔离与样式边界) · [独立构建](#5-模块化源树与单文件交付) · [工程共性](#6-超时刷新轮询与权限)
- [官方插件逐项积压](#官方插件逐项积压) · [源树和示例](#源树和示例)
- [Wave 1–4 改造路线图](#wave-14-改造路线图)

## 20 个官方插件全景

盘点口径为阶段 2A 机抽 `plugin-inventory.json` 的清单版本、执行模式、发行 JS 总行数，以及四批源码深审和用户实测提出的后续工作。P0 优先处理错误操作、审计结论、隐私或核心流程阻断，P1 处理高影响可靠性和产品缺口，P2 处理边界、体验与结构。P0/P1/P2 数按下文编号统计。同一机制的子症状合并为一个条目，跨插件共性由各包认领。门槛与主波次是本轮排期判断。门槛低表示可直接试用，中表示需认识一个前置概念，高表示需配置规则、流程或外部服务才能理解结果。

| 目录和积压 | ID | 版本 | 执行模式 | JS 总行数 | P0/P1/P2 | 小白上手门槛 | 推荐主波次 | 维护入口 |
| --- | --- | --- | --- | ---: | ---: | --- | --- | --- |
| [accounts](#accounts) | `kimicode-plus.accounts` | 1.1.1 | inline | 3,196 | 1/8/1 | 中 | Wave 1 | [AGENTS](../plugins/accounts/AGENTS.md) |
| [agent-config](#agent-config) | `kimicode-plus.agent-config` | 1.0.2 | inline | 2,133 | 2/4/4 | 高 | Wave 1 | [AGENTS](../plugins/agent-config/AGENTS.md) |
| [cache-guard](#cache-guard) | `kimicode-plus.cache-guard` | 1.0.2 | inline | 2,616 | 2/5/2 | 高 | Wave 1 | [AGENTS](../plugins/cache-guard/AGENTS.md) |
| [cockpit](#cockpit) | `kimicode-plus.cockpit` | 1.0.4 | inline | 4,311 | 1/6/1 | 中 | Wave 1 | [AGENTS](../plugins/cockpit/AGENTS.md) |
| [diagnostics](#diagnostics) | `kimicode-plus.diagnostics` | 1.0.2 | sandbox | 3,566 | 0/3/8 | 高 | Wave 2 | [AGENTS](../plugins/diagnostics/AGENTS.md) |
| [guard](#guard) | `kimicode-plus.guard` | 1.0.4 | inline | 2,733 | 0/3/6 | 中 | Wave 1 | [AGENTS](../plugins/guard/AGENTS.md) |
| [kct](#kct) | `kimicode-plus.kct` | 1.0.11 | inline | 2,908 | 0/3/7 | 低 | Wave 2 | [AGENTS](../plugins/kct/AGENTS.md) |
| [ledger](#ledger) | `kimicode-plus.ledger` | 1.0.3 | sandbox | 4,055 | 1/3/7 | 中 | Wave 1 | [AGENTS](../plugins/ledger/AGENTS.md) |
| [model-config](#model-config) | `kimicode-plus.model-config` | 1.0.2 | inline | 4,109 | 2/5/2 | 高 | Wave 1 | [AGENTS](../plugins/model-config/AGENTS.md) |
| [monitor](#monitor) | `kimicode-plus.monitor` | 1.1.5 | inline | 12,046 | 0/7/5 | 中 | Wave 2 | [AGENTS](../plugins/monitor/AGENTS.md) |
| [notifier](#notifier) | `kimicode-plus.notifier` | 1.1.2 | inline | 3,028 | 0/4/1 | 高 | Wave 2 | [AGENTS](../plugins/notifier/AGENTS.md) |
| [pass](#pass) | `kimicode-plus.pass` | 1.0.2 | inline | 3,686 | 0/4/6 | 高 | Wave 2 | [AGENTS](../plugins/pass/AGENTS.md) |
| [pet](#pet) | `kimicode-plus.pet` | 1.0.5 | inline | 4,506 | 0/4/5 | 低 | Wave 3 | [AGENTS](../plugins/pet/AGENTS.md) |
| [planner](#planner) | `kimicode-plus.planner` | 1.0.11 | inline | 4,376 | 2/4/1 | 中 | Wave 1 | [AGENTS](../plugins/planner/AGENTS.md) |
| [profiles](#profiles) | `kimicode-plus.profiles` | 1.0.2 | inline | 3,919 | 3/4/2 | 高 | Wave 1 | [AGENTS](../plugins/profiles/AGENTS.md) |
| [relay](#relay) | `kimicode-plus.relay` | 1.0.2 | inline | 5,281 | 3/5/1 | 高 | Wave 1 | [AGENTS](../plugins/relay/AGENTS.md) |
| [scheduler](#scheduler) | `kimicode-plus.scheduler` | 1.1.3 | inline | 3,003 | 0/3/1 | 中 | Wave 2 | [AGENTS](../plugins/scheduler/AGENTS.md) |
| [snippets](#snippets) | `kimicode-plus.snippets` | 1.0.2 | inline | 2,766 | 2/5/5 | 低 | Wave 1 | [AGENTS](../plugins/snippets/AGENTS.md) |
| [tweaks](#tweaks) | `kimicode-plus.tweaks` | 1.0.2 | inline | 794 | 0/0/10 | 低 | Wave 4 | [AGENTS](../plugins/tweaks/AGENTS.md) |
| [worktree](#worktree) | `kimicode-plus.worktree` | 1.0.1 | sandbox | 2,754 | 0/3/5 | 中 | Wave 2 | [AGENTS](../plugins/worktree/AGENTS.md) |

「静态」条目来自源码路径及契约核对。「批审实测」指前序审计运行的纯函数样例。「条件风险」取决于宿主返回形状、外部服务或竞争时序，按各条注明的条件复验。下文验证清单是后续修复的验收条件。批审没有覆盖真实桌面端的全量交互。

## 跨插件治理

### 1. 后台任务与子代理停滞判定重构

**首要产品验收**是让正常后台任务和子代理可以持续运行七八分钟以上，同时识别真正因额度耗尽、限流、工具循环或等待审批停止推进的任务。Cockpit 默认八分钟，按 `nowMs - t.startedAtMs >= stallMs` 筛任务，此处与 `kind` 无关。任务还被 `!isBackground` 条件挡在异常列表之外。Guard 默认十分钟，会比较 `status|phase|resultSummary|error` 的签名并尝试取时间戳、会话最近回合或首次看见时间。签名只跟踪所列字段。`NativeTask` 有任务类型、`child_agent_id`、开始/结束时间、结果和错误，当前结构缺少任务级 `last_activity_at`、`last_output_at` 和 `step_count`。证据见 [`cockpit/renderer.js:64`](../plugins/cockpit/renderer.js#L64)、[`cockpit/renderer.js:980–982`](../plugins/cockpit/renderer.js#L980-L982)、[`cockpit/renderer.js:1021–1041`](../plugins/cockpit/renderer.js#L1021-L1041)、[`guard/renderer.js:22–24`](../plugins/guard/renderer.js#L22-L24)、[`guard/renderer.js:606–685`](../plugins/guard/renderer.js#L606-L685)、[`kap_events.go:39–61`](../internal/desktop/kap_events.go#L39-L61)。

| 判定层级 | 可接受的信号 | 胶囊和详情 |
| --- | --- | --- |
| 长耗时运行中 | 新输出、步骤、工具结果仍到达，或只有启动时间 | 中性展示总耗时，有心跳时显示最近进展。无心跳时显示「运行较久（无法探测输出活跃度）」。不计异常红点，主操作为「查看实时进展」或「打开会话」 |
| 疑似无进展 | 有可归属的进展观测，连续观测窗口没有新进展，或限流重试长时间没有推进 | 关注态独立计数，展示静默时长、最后一次进展与依据，先进入会话排查 |
| 已确认异常 | 明确错误、额度耗尽、可靠识别的重复失败/工具循环、确证的审批阻塞、或在可靠输出观测下出现真正长时间静默 | 异常红点及具体原因。审批给「去确认」，额度或限流给「查看限制／恢复」，其余给「查看进展」，中止保留为次操作 |

先按 `kind === "agent"`、`kind === "subagent"` 或存在 `child_agent_id` 识别子代理，再与 shell、未知类型区分。子代理优先看有明确归属的会话回合、steps、子代理和工具事件，shell 优先看任务输出和状态事件。活动要按会话、任务、子代理或回合关联，父会话无关事件不能刷新子任务静默时钟。缓存丢帧、首次观测、跨窗、重连或时间戳倒退时保留观测可信度。普通退避期间显示下一次重试，短期限流不立即升级。Cockpit 负责展示与操作，Guard 提供带证据、来源和观测时间的告警快照，两路共用分类口径并按会话与任务去重。审批阻塞在相应队列可见，同一原因只计一次。

**纯插件热更可落地**：移除启动总耗时对异常的直接触发，修复后台分支漏收集，以已有 turns/steps、错误和工具事件、审批状态作分级和降级。**需先发核心版**：L2 在 KAP 和 `NativeTask` 增加可选 `last_activity_at`、`last_output_at`、`step_count`，核对 `tasks.list`、会话视图、事件流与 SDK 投影的一致性。仅在来源确有观测时回填，旧客户端缺字段走兼容降级。验收覆盖同样过去十分钟但持续输出的 shell 与子代理、静默后恢复、纯后台真实阻塞、两任务隔离、缺心跳、中断重连和重复通知。

### 2. 全量插件小白易用性与人性化引导规范（Onboarding & Value Visibility）

- **首屏三秒**用一句话同时说清「我能完成什么」和「相较在聊天里手动做节省哪一步」。首个操作提供可编辑示例或只读预览，清楚标出触发前后、作用对象与影响范围。默认路径能从入口直达第一份可见结果。高级规则、供应商详情、诊断术语放在展开区。
- **空态与引导**区分尚未配置、当前没有数据、宿主能力不可用和读取失败。随原因提供配置、试用、打开源会话或重试。引导可随时重新打开。空态样例与真实数据有明确标记。
- **进度和结果**显示当前步骤、等待对象、实际模型或来源、最近更新时间及下一步。等待无需伪造百分比。结果给出回看入口和影响范围。部分成功、旧缓存、结果未核实分别说明。状态同时用文字与色彩表达。
- **错误与恢复**将错误写成「发生了什么、当前保留了什么、下一步做什么」。发送结果不确定时先核对投递，按需让用户选择。保存失败保留编辑内容。键盘、焦点、中文输入法与滚动在后台刷新时可继续使用。
- **验收**让首次使用者从首屏复述价值、开始一次示例，运行时指出当前步骤、下一操作与结果去向。测试入口、空态、活动、完成、错误和恢复在右栏、主区、悬浮窗等实际交付表面的一致性。

**任务接力作为首个样板**。用户先选「三个独立对话分别规划、实现、审核」或「保留当前上下文实现与修测，另开对话验收」。在开跑前展示各步的模型及选择理由，让用户从可用模型绑定「擅长规划／实现／审查」的角色，清楚标明沿用默认或改用候选的情形。新会话以干净上下文降低前序惯性，由可审阅交接包保留必要信息。用真实链路显示当前阶段、会话链接、哪些上下文被继承、上步产物如何进入下步提示词、何时等用户确认。模板与实际行为的差异和数据范围在 [relay](#relay) 段落逐项列出。

### 3. 32 KiB 单值存储治理

`storage.set` 和设置单值的 CAS 都对字符串字节长度执行 32 KiB 限制，超出返回 413 `PLUGIN_STORAGE_LIMIT`。在最终 JSON 序列化后计算 UTF-8 字节，给索引、日志、草稿和每条记录预留边界。裁剪先去冗余日志及可回看的摘要，以完整 Unicode 字符计边界，报告删减范围。各包以约 28 KiB 作保守预算，超大内容分为索引加独立记录或有既有授权的 blob。参考 `snippets` 已有的分片思路，同时避免每次编辑重写全库。证据见 [`actions.go:18–22`](../internal/plugins/actions.go#L18-L22)、[`actions.go:847–848`](../internal/plugins/actions.go#L847-L848)、[`actions.go:981–982`](../internal/plugins/actions.go#L981-L982)、[`snippets/renderer.js:1122–1145`](../plugins/snippets/renderer.js#L1122-L1145)。

迁移先读旧键，逐条写并读回新数据，最后更新索引，再回收旧代；对同键串行合并写或使用 CAS。提交失败保持上一份可读快照与可编辑内存，显示「未保存／可重试」。边界回归覆盖中文、emoji、转义、大小恰好达限、并发、单分片失败、索引写失败、热更迁移、回退及重启读回。优先处理 [cockpit](#cockpit)、[relay](#relay)、[planner](#planner)、[notifier](#notifier) 的字符数或聚合键，以及 [kct](#kct)、[ledger](#ledger)、[profiles](#profiles) 的一致性与反馈。

### 4. 执行隔离与样式边界

Inline 入口从 Blob 导入宿主同一 realm，SDK 能力只限制跨桥动作。`monitor` 会替换宿主全局对象，`tweaks` 会将根级主题样式直接写入宿主，体现了实际边界。Sandbox 入口使用 `allow-scripts` iframe 和 `connect-src 'none'`，经桥接访问能力。深审对这组 DOM 构造和 Monitor 模板的检查未报告已利用的 XSS。重点是全局状态及样式影响、自动审批与终止能力的隔离强度。证据见 [`loader.ts:4–29`](../web/src/plugin-runtime/loader.ts#L4-L29)、[`sandbox.ts:14–17`](../web/src/plugin-runtime/sandbox.ts#L14-L17)、[`monitor-src/src/host.js:282–299`](../plugins/monitor-src/src/host.js#L282-L299)、[`tweaks/renderer.js:302–335`](../plugins/tweaks/renderer.js#L302-L335)。

插件先注入私有适配器、把 CSS 限定在具名挂载范围、清理监听和全局引用、按动作与贡献点删多余声明。高权限的 `pass`、`guard` 优先验证 sandbox 可用的挂载、事件、审批和停止链路。迁移前验证独立窗口、权限与兼容，命令策略、撤销和文件边界在核心侧保持权威。主题、原生菜单、浏览器视图等必须修改宿主的能力，应由宿主提供声明式 token、可验证的作用域和生命周期；新增 Go 动作或权限门禁时先发兼容核心。

### 5. 模块化源树与单文件交付

源树统一为 `plugins/<name>-src/src/{model,services,state,ui,styles}`，分别承载纯规则、SDK 适配、唯一运行状态、视图、样式。每个源树的 `build/bundle.mjs` 保留三行兼容入口，构建实现统一位于 `plugins/build/`（`config.mjs` 声明各源树入口与产物，`cli.mjs` 执行 esbuild、单文件门禁与原子发布，`monitor.mjs` 保留 vendor 锁、补丁与 `NOTICE` 专用流程），生成清单声明的自包含 `renderer.js`、`frame.js` 或 `settings.js`，设置与主入口可各自独立成包内文件。`plugins/<name>/` 仅存发布入口、清单、声明资源与相应许可，`src/`、构建脚本、测试绝不放进发行目录。公开 SDK/UIKit 优先，稳定的小型控件、存储、主题和生命周期纯工具可作为构建依赖内联、tree-shake，各包独立签名与运行。证据见 [插件维护规则](../plugins/AGENTS.md)、[`loader.ts:4–29`](../web/src/plugin-runtime/loader.ts#L4-L29)、[`sandbox.ts:956–979`](../web/src/plugin-runtime/sandbox.ts#L956-L979)、[`plugins/build/monitor.mjs`](../plugins/build/monitor.mjs) 的 `verifyVendor`、`verifyPatches` 与 `buildCandidateTree`。

先抽纯模型和测试，再迁 RPC 与存储，随后稳定状态和 DOM 生命周期，最后拆样式与挂载装配。验证无运行时相对 import、跨插件 import 或外部 chunk，测试实际 Blob/iframe 入口、重复构建、声明资源、包内容摘要、ZIP、签名及历史客户端可安装。Monitor 继续从现有源树改，产物由构建生成。

### 6. 超时刷新轮询与权限

- **超时与取消**。巡检、探测和普通读取使用 SDK 的 `signal`，按请求/批次设时限和可取消状态，过期回复按 generation 丢弃。超时后展示已返回的数据和本次未完成项。提交类操作区分「未送达」与「结果未知」，先做回读或回执核对。证据见 [`web/src/plugin-sdk/index.ts:24–29`](../web/src/plugin-sdk/index.ts#L24-L29)、[`guard/renderer.js:1783–1813`](../plugins/guard/renderer.js#L1783-L1813)、[`diagnostics/frame.js:2280–2296`](../plugins/diagnostics/frame.js#L2280-L2296)。
- **刷新与生命周期**。按稳定 ID 增量更新卡片，编辑区、滚动和选区挂在稳定容器，校验中文输入法组合态。注册异步资源前建立清理袋，返回后检查生命周期，避免重复释放宿主已托管的挂载。长列表用索引、分频与退避合并请求。证据见 [`runtime.ts:2420–2520`](../web/src/plugin-runtime/runtime.ts#L2420-L2520)、[`profiles/renderer.js:3709–3786`](../plugins/profiles/renderer.js#L3709-L3786)。
- **后台轮询**。窗口隐藏或表面不可见时暂停展示型轮询并释放排队刷新，恢复后合并补读。保留对真正后台任务、审批、定时和提醒有业务意义的事件订阅；未知覆盖率要显示。证据见 [`monitor-src/src/datasource.js:377–384`](../plugins/monitor-src/src/datasource.js#L377-L384)、[`worktree/frame.js:1300–1322`](../plugins/worktree/frame.js#L1300-L1322)。
- **耦合与权限**。去掉通过兄弟插件 DOM 或私有 store 获取状态的方式，改用宿主槽位或版本化命令快照，目标缺席时提供独立降级和有限重试。按清单、动作、订阅和宿主贡献点一起核对授权。`diagnostics`、`ledger` 的 `ui:main-area` 是可优先收窄的候选。三个 sandbox 包的 `commands` 仍承载清单声明的打开命令，是否保留要以入口需求和宿主注册为准。证据见 [`profiles/renderer.js:1494–1507`](../plugins/profiles/renderer.js#L1494-L1507)、[`guard/renderer.js:1345–1380`](../plugins/guard/renderer.js#L1345-L1380)、[`runtime.ts:284–303`](../web/src/plugin-runtime/runtime.ts#L284-L303)、[`362–375`](../web/src/plugin-runtime/runtime.ts#L362-L375)。

## 官方插件逐项积压

各节包含同一套验证要求。优先用纯函数或注入 SDK 的测试覆盖规则与时序，再在隔离桌面环境跑入口、真实动作和热更生命周期。证据链接的文件行号以本轮工作树为准。蓝图中的模块名是待实施设计。

### accounts

`kimicode-plus.accounts` 1.1.1 · inline · `renderer.js` 主入口与设置。**价值**：在一处看剩余额度、选账号，遇到用量限制时可换账号接着跑，省去在聊天间切换登录和重发任务。

**代码级优化清单**

- **P0-01 快速切号会串目标。** A 的预检晚于 B 回包会覆盖 B，列表的迟到 `finally` 也会提前结束预检的 loading。为列表、预检和返回动作递增请求代次，请求回写按代次与挂载检查，确认时校验预检目标 ID。 [`renderer.js:1731–1769`](../plugins/accounts/renderer.js#L1731-L1769)
- **P1-01 手动强查被并发自动扫描吞掉。** 自动扫描跳过 `checked`，在途时手动调用复用旧 Promise。对待扫模式做 `manual` 优先的单飞队列，手动请求等实际强查完成。 [`renderer.js:2692`](../plugins/accounts/renderer.js#L2692)、[`2724–2728`](../plugins/accounts/renderer.js#L2724-L2728)
- **P1-02 续跑快照乱序。** 强制请求与非强制请求并行回写，事件重查还继承 `manual`。按请求代次提交，事件合并走非强制路径，用迭代排空待刷新。 [`renderer.js:2743–2765`](../plugins/accounts/renderer.js#L2743-L2765)
- **P1-03 设置首读和写入竞争。** `savePref` 可拿默认副本覆盖另外的已存开关。等待首读，串行合并偏好写入，并阻止迟到快照回写。 [`renderer.js:2644–2651`](../plugins/accounts/renderer.js#L2644-L2651)、[`3088–3097`](../plugins/accounts/renderer.js#L3088-L3097)
- **P1-04 浮层时序取决于宿主。** 某些宿主若异步调用 `mount` 回调，快速切换会双挂载，接力卡会提前清理。以挂载句柄表示注册成功，回调校验实例与存活，只有挂载失败时回退。 [`renderer.js:2208–2246`](../plugins/accounts/renderer.js#L2208-L2246)、[`2934–3044`](../plugins/accounts/renderer.js#L2934-L3044)
- **P1-05 接力二次校验与收起状态错误。** 新快照未用于核对，外部换号可穿透完成提示，关闭会把未完成项标已处理。直接用新快照核对目标，完成前复核实际账号，收起保留任务及失败后的重试入口。 [`renderer.js:2858–2916`](../plugins/accounts/renderer.js#L2858-L2916)、[`2960–3018`](../plugins/accounts/renderer.js#L2960-L3018)
- **P1-06 删除确认可重入。** 单实例删除对话框与危险操作共用事务锁，提交完成后统一解锁。 [`renderer.js:1125–1149`](../plugins/accounts/renderer.js#L1125-L1149)、[`1516–1522`](../plugins/accounts/renderer.js#L1516-L1522)
- **P1-07 后台刷新毁掉改名节点，去重集合增长。** 账号列表用稳定行，仅更新非编辑区域，为 `handled` 设容量和失效策略。 [`renderer.js:1158–1166`](../plugins/accounts/renderer.js#L1158-L1166)、[`1532–1540`](../plugins/accounts/renderer.js#L1532-L1540)、[`2630`](../plugins/accounts/renderer.js#L2630)、[`2666`](../plugins/accounts/renderer.js#L2666)
- **P1-08 依赖 Vue/Pinia 私有态、菜单类名及合成按键，头像接收宽地址。** 插件先限制头像为可信 HTTPS 或受体积限制的图片数据，后续宿主提供当前模型和菜单关闭的稳定 API。 [`renderer.js:254–273`](../plugins/accounts/renderer.js#L254-L273)、[`357–362`](../plugins/accounts/renderer.js#L357-L362)、[`2307–2320`](../plugins/accounts/renderer.js#L2307-L2320)、[`2366`](../plugins/accounts/renderer.js#L2366)
- **P2-01 设置页与账户页状态分裂。** 设置入口缺共享接力控制器，多入口重复轮询，偏好读取前留白。用引用计数共享轮询、切号和接力状态，增加局部加载态。 [`renderer.js:832–858`](../plugins/accounts/renderer.js#L832-L858)、[`2433–2505`](../plugins/accounts/renderer.js#L2433-L2505)、[`3182–3196`](../plugins/accounts/renderer.js#L3182-L3196)

**三秒上手与状态**：首屏「一眼看剩余额度，换个账号继续当前任务」，示范当前与目标账号。空态引导添加账号或等额度读取。运行态依次显示「核对账号 → 切换 → 可选续跑」，保留来源会话链接。结果说明当前账号及续跑是否送达。错误区分账号失效、Vault 锁定和续跑未确认，原任务留在卡片可继续处理。

**目标源树**：`plugins/accounts-src/src/` 的 `model/quota.js`、`services/accounts.js`、`state/{quick-switch,relay}.js`、`ui/{manager,account-menu,relay-card}.js`、`styles/accounts.css`，按清单合成入口。

**独立验证**：扩 `web/tests/accounts.test.ts` 覆盖 A/B 预检乱序、手工强查期间事件到达、未完成卡片收起再恢复。隔离桌面走添加、改名、取消删除和真实切号，两个入口同时打开时只保留一套轮询，核对额度与账号、中文输入和卸载。

### agent-config

`kimicode-plus.agent-config` 1.0.2 · inline · `renderer.js` 主入口与设置。**价值**：提前决定子代理采用哪些模型和工具何时需你确认，聊天派发时沿用这套规则。

**代码级优化清单**

- **P0-01 多级模型 ID 被截断。** 当 `provider` 已单独提供，只有完整 ID 以同名供应商前缀开头才剥离，其他模型路径保留原样。与 Profiles 共用单测与构建期模型归一化。 [`renderer.js:375–384`](../plugins/agent-config/renderer.js#L375-L384)
- **P0-02 草稿的 `revision` 被同步悄悄换新。** 两个视图并行编辑时旧草稿能覆盖新配置。将草稿基线与远端快照分离，保留旧提交 revision 并展示冲突，读回后用户显式合并或刷新。 [`renderer.js:676–698`](../plugins/agent-config/renderer.js#L676-L698)、[`1405–1416`](../plugins/agent-config/renderer.js#L1405-L1416)、[`1476–1487`](../plugins/agent-config/renderer.js#L1476-L1487)、[`1933–1940`](../plugins/agent-config/renderer.js#L1933-L1940)
- **P1-01 迟到刷新覆盖编辑。** 池和权限两区的刷新使用各自代次，保存作废在途读取，静默刷新按草稿保护策略写回，顶栏按钮接子区忙碌态。 [`renderer.js:700–725`](../plugins/agent-config/renderer.js#L700-L725)、[`1489–1510`](../plugins/agent-config/renderer.js#L1489-L1510)、[`2072–2080`](../plugins/agent-config/renderer.js#L2072-L2080)
- **P1-02 命令注册早于清理挂钩。** 注册前挂清理，迟到的句柄或命令按当前生命周期立即释放。 [`renderer.js:2011–2045`](../plugins/agent-config/renderer.js#L2011-L2045)
- **P1-03 权限表达式只看首括号和末尾。** 对工具名、非空参数、括号平衡及转义采用与宿主一致的语法并标出错误位置。 [`renderer.js:427–441`](../plugins/agent-config/renderer.js#L427-L441)
- **P1-04 草稿提示与按钮滞后。** 常驻页脚「放弃修改」与状态节点，编辑即时去除成功提示，无变更时禁用保存。 [`renderer.js:861–866`](../plugins/agent-config/renderer.js#L861-L866)、[`1368–1378`](../plugins/agent-config/renderer.js#L1368-L1378)、[`1748–1751`](../plugins/agent-config/renderer.js#L1748-L1751)、[`1911–1921`](../plugins/agent-config/renderer.js#L1911-L1921)
- **P2-01 鼠标离开会覆盖输入焦点的拖拽禁用。** 只允许拖动行手柄，保持文本拖选。 [`renderer.js:1208–1217`](../plugins/agent-config/renderer.js#L1208-L1217)、[`1236–1245`](../plugins/agent-config/renderer.js#L1236-L1245)
- **P2-02 每行重复扫描模型表。** 预建模型 key 集合与基础选项，统一空白规范化，缺失项单独显示。 [`renderer.js:1182–1190`](../plugins/agent-config/renderer.js#L1182-L1190)
- **P2-03 同步向全局 `window` 广播完整配置。** 模块内订阅并跨窗口只发变更通知，从受控入口取数据。 [`renderer.js:581–588`](../plugins/agent-config/renderer.js#L581-L588)、[`1422–1429`](../plugins/agent-config/renderer.js#L1422-L1429)、[`1946–1953`](../plugins/agent-config/renderer.js#L1946-L1953)
- **P2-04 权限规则按顺序判定，页面缺调整顺序途径。** 提供键盘可用的上移、下移，提示先匹配的规则生效，两设置区复用状态提示。 [`renderer.js:1714`](../plugins/agent-config/renderer.js#L1714)、[`1777–1894`](../plugins/agent-config/renderer.js#L1777-L1894)

**三秒上手与状态**：首屏「为分派出去的小任务选模型，决定什么时候需要你点允许」。空态给一个模型用途与一条规则示例。编辑实时模拟「这次会匹配哪条」，区分未保存、提交和读回。结果显示已生效的池、顺序与规则，冲突保留草稿并可比较和重载。

**目标源树**：`plugins/agent-config-src/src/` 的 `model/{models,rules}.js`、`services/agents.js`、`state/{pool,rules,sync}.js`、`ui/{pool-section,permissions-section}.js`、`styles/settings.css`。

**独立验证**：在 `web/tests/plugin-stage2.test.ts` 相邻用例覆盖多级 ID、非法括号、双窗 409、在途刷新遇当前草稿、注册中卸载。隔离桌面核对规则排序后保存、回显与双表面同步。

### cache-guard

`kimicode-plus.cache-guard` 1.0.2 · inline · `renderer.js` 主入口与设置。**价值**：在会话里看到缓存和续跑状态，能决定隔多久保留一次上下文并查看每次是否成功。

**代码级优化清单**

- **P0-01 保活回包写入另一会话。** `applyMode` 跨 `await` 使用可变化的 `sessionId`，换会话后会把 A 缓存写到 B 并关掉 B 的浮层。进入动作时冻结 ID，提交与缓存按这个 ID 路由，当前浮层同 ID 时才更新或关闭。 [`renderer.js:2373–2395`](../plugins/cache-guard/renderer.js#L2373-L2395)、[`2452–2456`](../plugins/cache-guard/renderer.js#L2452-L2456)
- **P0-02 浮层清理依赖 `mount` 同步时序。** 若同步回调内先清理，句柄仍未初始化；若回调延后，浮层可能立即被销毁。前置声明可空句柄，以挂载生命周期管理清理，处理同步与延迟两种契约。该崩溃需特定回调顺序，保留夹具验证。 [`renderer.js:2055`](../plugins/cache-guard/renderer.js#L2055)、[`2452–2478`](../plugins/cache-guard/renderer.js#L2452-L2478)
- **P1-01 数字输入失焦触发整区替换。** 入队时就重建卡片会吞紧接的点击或焦点，改为稳定节点和局部 pending、数值回读。 [`renderer.js:620–669`](../plugins/cache-guard/renderer.js#L620-L669)、[`1186–1220`](../plugins/cache-guard/renderer.js#L1186-L1220)
- **P1-02 刷新绕过编辑保护重画表单。** `editingCount` 同时约束后台渲染，待编辑结束合并刷新。 [`renderer.js:1678–1700`](../plugins/cache-guard/renderer.js#L1678-L1700)
- **P1-03 策略广播关闭次数编辑。** 同会话事件保留自定义表单与次数草稿，在线事件已提交的请求不重复执行 finally 重绘。 [`renderer.js:2342–2371`](../plugins/cache-guard/renderer.js#L2342-L2371)、[`2425–2438`](../plugins/cache-guard/renderer.js#L2425-L2438)
- **P1-04 命令注册和多工具栏资源管理不完整。** 先注册清理，显式处理命令迟到和卸载，按钮用集合跟踪，关闭浮层归还焦点给实际触发节点。 [`renderer.js:1958`](../plugins/cache-guard/renderer.js#L1958)、[`2536`](../plugins/cache-guard/renderer.js#L2536)、[`2556–2607`](../plugins/cache-guard/renderer.js#L2556-L2607)
- **P1-05 记录失败显示为空，收据并发和隐藏首刷无保障。** 独立错误态，收据请求代次与合并，可见时保证首刷。 [`renderer.js:1601–1626`](../plugins/cache-guard/renderer.js#L1601-L1626)、[`1842–1849`](../plugins/cache-guard/renderer.js#L1842-L1849)
- **P2-01 后台缓存事件总拉全套接口，两次绘制历史。** 按数据变化分频、合并绘制，会话缓存按容量或 TTL 清理，原生监听纳入清理袋。 [`renderer.js:585`](../plugins/cache-guard/renderer.js#L585)、[`1663–1700`](../plugins/cache-guard/renderer.js#L1663-L1700)、[`1767–1782`](../plugins/cache-guard/renderer.js#L1767-L1782)、[`1955`](../plugins/cache-guard/renderer.js#L1955)
- **P2-02 0% 图示有宽度，换区间缺等待提示。** 真零归零，正值保留可见宽度，区间切换仅局部加载。 [`renderer.js:1017–1020`](../plugins/cache-guard/renderer.js#L1017-L1020)、[`1058–1077`](../plugins/cache-guard/renderer.js#L1058-L1077)、[`1429–1432`](../plugins/cache-guard/renderer.js#L1429-L1432)

**三秒上手与状态**：首屏「空闲时保留可复用的对话内容，下次接着问」，用当前会话示例解释「保活」和消耗。无数据时说明何时产生记录，运行中显示下次检查、剩余次数、最新回执。结果给出具体会话及费用信息，失败区分暂无额度、策略未生效与读取失败并给重试。

**目标源树**：`plugins/cache-guard-src/src/` 的 `model/{policy,formatters}.js`、`services/{metrics,keepalive}.js`、`state/{dashboard,session-menu}.js`、`ui/{dashboard,session-popover}.js`、`styles/cache-guard.css`。

**独立验证**：扩 `web/tests/plugin-stage2.test.ts` 的可控宿主夹具，测试 A 发送/B 切换、两种浮层挂载时序、失焦后点击不丢、刷新和输入并行、收据乱序、隐藏后首显及停用卸载。

### cockpit

`kimicode-plus.cockpit` 1.0.4 · inline · `renderer.js`。**价值**：在一个面板看所有会话和后台任务跑到哪、谁在等你，少来回打开聊天找状态。

**代码级优化清单**

- **P0-01 后台任务异常漏报与长任务误报。** 默认八分钟卡线用任务启动总时长，`!isBackground` 又挡住纯后台任务的异常。按任务类型、证据和静默时长采用[三层状态](#1-后台任务与子代理停滞判定重构)，把主回合与子任务判定分离。无法读取活动时仅标长耗时，真实阻塞在纯后台会话也可透出。 [`renderer.js:64`](../plugins/cockpit/renderer.js#L64)、[`752–789`](../plugins/cockpit/renderer.js#L752-L789)、[`980–982`](../plugins/cockpit/renderer.js#L980-L982)、[`1021–1041`](../plugins/cockpit/renderer.js#L1021-L1041)
- **P1-01 本地时钟与服务端时间混比，乱序失败事件可结束新回合。** 按 `turnId` 归因，优先同源服务端时戳，缺 ID 时限制抑制窗口，对 `turns.failed` 也校验 ID。 [`renderer.js:940–944`](../plugins/cockpit/renderer.js#L940-L944)、[`2337–2347`](../plugins/cockpit/renderer.js#L2337-L2347)
- **P1-02 详情请求前清任务事件队列。** 请求失败或被抢占会丢事件。取队列快照，只有当前且成功的请求提交后，按事件序列裁剪已合入项。 [`renderer.js:2115–2122`](../plugins/cockpit/renderer.js#L2115-L2122)、[`2144`](../plugins/cockpit/renderer.js#L2144)、[`2180–2203`](../plugins/cockpit/renderer.js#L2180-L2203)
- **P1-03 操作成功后刷新被旧轮询占用。** 审批成功按 interaction ID 本地移除，停止/中止标回读中，单飞队列为人工操作安排下一轮强刷。 [`renderer.js:2013–2018`](../plugins/cockpit/renderer.js#L2013-L2018)、[`2546–2549`](../plugins/cockpit/renderer.js#L2546-L2549)、[`2587`](../plugins/cockpit/renderer.js#L2587)、[`2615`](../plugins/cockpit/renderer.js#L2615)
- **P1-04 Guard 消息缺 `sinceMs`，冷启动丢告警、同会话重复、HUD 固定过期。** 由 `at` 和持续时长得到起点，首刷前保留快照、按任务与会话合并，使用快照新鲜度及存活状态。 [`renderer.js:18–40`](../plugins/cockpit/renderer.js#L18-L40)、[`1863–1889`](../plugins/cockpit/renderer.js#L1863-L1889)、[`2043`](../plugins/cockpit/renderer.js#L2043)、[`2268–2269`](../plugins/cockpit/renderer.js#L2268-L2269)、[`3021`](../plugins/cockpit/renderer.js#L3021)、[`3207`](../plugins/cockpit/renderer.js#L3207)
- **P1-05 HUD 快照可能超单值字节预算，写失败静默。** 先压细节与旧告警并保持关键 ID，按 JSON UTF-8 边界控制，失败显示快照时间与同步错误。 [`renderer.js:13–32`](../plugins/cockpit/renderer.js#L13-L32)、[`1863–1867`](../plugins/cockpit/renderer.js#L1863-L1867)
- **P1-06 多视图整树刷新、测量抖动及长驻集合。** 按项增量更新并保留选区和滚动，测量合到一帧，对焦点刷新节流，对 `endedIds` 设上限并释放所有视图引用。 [`renderer.js:2391`](../plugins/cockpit/renderer.js#L2391)、[`3438–3451`](../plugins/cockpit/renderer.js#L3438-L3451)、[`3667`](../plugins/cockpit/renderer.js#L3667)、[`4046–4057`](../plugins/cockpit/renderer.js#L4046-L4057)、[`4113–4115`](../plugins/cockpit/renderer.js#L4113-L4115)、[`4292–4303`](../plugins/cockpit/renderer.js#L4292-L4303)
- **P2-01 HUD 异常详情入口缺失、设置同步依赖切焦点。** 增加查看证据和会话入口，用设置变更刷新所有表面，移除只写的 `hudApprovalIndex`。 [`renderer.js:1544`](../plugins/cockpit/renderer.js#L1544)、[`2273–2296`](../plugins/cockpit/renderer.js#L2273-L2296)、[`3194–3250`](../plugins/cockpit/renderer.js#L3194-L3250)

**三秒上手与状态**：首屏「所有任务一处看，等你确认和真正报错的先处理」。空态分无会话、无运行与暂取不到。运行卡列主/子任务、总耗时、最近进展和观测可信度，胶囊主按钮用「查看实时进展／会话」。完成显示结果与来源，查询失败仍保留标时的上次快照，异常才显示中止等恢复操作。

**目标源树**：`plugins/cockpit-src/src/` 的 `model/{session-classifier,task-progress}.js`、`services/{activity,sessions,hud}.js`、`state/{polling,view-cache,guard-alerts}.js`、`ui/{panel,hud,cards}.js`、`styles/cockpit.css`。

**独立验证**：扩 `web/tests/plugin-cockpit-hud.test.ts` 和 `web/tests/plugin-pet-relay-cockpit.test.ts`。覆盖[停滞矩阵](#1-后台任务与子代理停滞判定重构)、乱序回合和丢事件、冷/热开 HUD、同任务去重、审批回读、中文超长快照和刷新期间保持焦点。

### diagnostics

`kimicode-plus.diagnostics` 1.0.2 · sandbox · `frame.js`。**价值**：把工具和服务报错整理成可定位的线索，还能单独测哪个服务连不上，省去在聊天记录里翻日志。

**代码级优化清单**

- **P1-01 工具服务探测可能拖住整批。** 单服务与批次各有中止信号，给单服务超时结果，剩余队列继续。是否可触发取决于服务和宿主是否及时结束请求，夹具注入永不 resolve 的 RPC。 [`frame.js:2280–2296`](../plugins/diagnostics/frame.js#L2280-L2296)、[`2334–2352`](../plugins/diagnostics/frame.js#L2334-L2352)
- **P1-02 单一活跃错误链把交错重试拆碎。** 按目标和根因指纹保有活跃簇，成功关闭同目标簇，事件边界关闭本范围内的簇。 [`frame.js:1614–1701`](../plugins/diagnostics/frame.js#L1614-L1701)
- **P1-03 同父调用的并行失败被误认成重试。** `retryOf` 或明确的递增 attempt 才认同一次重试，兄弟调用标「并行」并保留不同根因。 [`frame.js:1654–1658`](../plugins/diagnostics/frame.js#L1654-L1658)
- **P2-01 每回合重复键只看 `turnId`。** 加错误码和首行指纹，保留同回合的独立原因。 [`frame.js:1336–1344`](../plugins/diagnostics/frame.js#L1336-L1344)、[`1395–1418`](../plugins/diagnostics/frame.js#L1395-L1418)
- **P2-02 每工具事件重复猜服务并排序。** 入口预排序，事件规范化一次，复用服务匹配结果。 [`frame.js:986–1004`](../plugins/diagnostics/frame.js#L986-L1004)、[`1276–1297`](../plugins/diagnostics/frame.js#L1276-L1297)
- **P2-03 并发导致跳过的探测计为失败。** 返回明确 `skipped`，完成页分别统计通过、失败、跳过与取消。 [`frame.js:2267`](../plugins/diagnostics/frame.js#L2267)、[`2338–2341`](../plugins/diagnostics/frame.js#L2338-L2341)
- **P2-04 每个结果整页重建、全量落盘。** 稳定进度和结果节点，探测历史按字节预算合并提交。 [`frame.js:1947–1987`](../plugins/diagnostics/frame.js#L1947-L1987)、[`2343`](../plugins/diagnostics/frame.js#L2343)
- **P2-05 翻页全量重算聚类。** 保留历史时间线和缓存，追加旧页时只连接受影响的链。 [`frame.js:2229–2249`](../plugins/diagnostics/frame.js#L2229-L2249)
- **P2-06 成功探测路径缺插件侧脱敏。** 当前 `sanitizeMCPTestPayload` 宿主白名单限制输出字段，扩字段后会有风险。成功和失败都走 `redactor`，报告和 `lastError` 再核对输出。 [`frame.js:2290–2295`](../plugins/diagnostics/frame.js#L2290-L2295)、[`internal/plugins/v2.go:2299–2335`](../internal/plugins/v2.go#L2299-L2335)
- **P2-07 静默刷新清除展开区的选区和滚动。** 错误卡和导出文本用稳定节点，按 ID 更新。 [`frame.js:2000–2009`](../plugins/diagnostics/frame.js#L2000-L2009)、[`3471–3485`](../plugins/diagnostics/frame.js#L3471-L3485)
- **P2-08 清单的 `ui:main-area` 可收窄。** 当前贡献点是右栏，保留其打开入口及 `commands`。虽 frame 未手动注册，宿主会注册声明式命令。核对 popout 和右栏后移除未用主区权限。 [`plugin.json:17–40`](../plugins/diagnostics/plugin.json#L17-L40)、[`runtime.ts:345–375`](../web/src/plugin-runtime/runtime.ts#L345-L375)

**三秒上手与状态**：首屏「检查工具连接，找到这串报错最早的原因」，将「MCP」展开解释为工具服务。空态提供检查当前会话或测一个服务。进度分已测、等待、超时、取消，结果卡给首条原因、所属工具和来源会话，错误可单项重试。导出前显示可见脱敏范围。

**目标源树**：`plugins/diagnostics-src/src/` 的 `model/{normalize,errors,timeline,clusters}.js`、`services/{probe,report}.js`、`state/{controller,history}.js`、`ui/{mcp-view,failures-view}.js`、`styles/diagnostics.css`，构建 `frame.js`。

**独立验证**：用原 `web/tests/plugin-redact.test.ts` 与沙箱夹具覆盖探测超时/取消、跳过统计、A/B/A 交错重试、并行兄弟、空结果、上下游脱敏及导出选区保留，复核右栏入口权限最小化。

### guard

`kimicode-plus.guard` 1.0.4 · inline · `renderer.js`。**价值**：在聊天继续跑的时候发现重复失败、真实停滞或缓存命中明显下滑，给出证据与处理入口。

**代码级优化清单**

- **P1-01 静默证据和任务状态需要分级。** 默认十分钟，观察签名只覆盖四字段，流式路径还未共享 `taskObservations`。非 running 状态被过滤，可能丢审批/阻塞，也可能让持续输出的任务显示高危。轮询与事件共享任务观察表，明确终态、待审批、未知状态并持有覆盖标记；在旧宿主用归属可靠的 turns/steps/错误/循环信号。活动字段未回传或只见开始时间时显示「运行较久（无法探测输出活跃度）」。与 Cockpit 共用证据级别。前序批审未实测 `tasks.list` 的实际返回覆盖，缺字段路径用兼容夹具验收。 [`renderer.js:22–24`](../plugins/guard/renderer.js#L22-L24)、[`525–526`](../plugins/guard/renderer.js#L525-L526)、[`606–685`](../plugins/guard/renderer.js#L606-L685)、[`1832–1840`](../plugins/guard/renderer.js#L1832-L1840)、[`1995–2005`](../plugins/guard/renderer.js#L1995-L2005)
- **P1-02 单个挂起 RPC 拖住整轮巡检。** 给每个请求中止与超时，未成功者标记覆盖受限，其余继续；代次与巡检总时限保证释放 `scanInFlight`。 [`renderer.js:1693–1698`](../plugins/guard/renderer.js#L1693-L1698)、[`1783–1813`](../plugins/guard/renderer.js#L1783-L1813)、[`1895–1904`](../plugins/guard/renderer.js#L1895-L1904)、[`1950–1957`](../plugins/guard/renderer.js#L1950-L1957)
- **P1-03 缓存冷启动视作波动。** 缓存创建计入分母，冷启动读命中可为零。以有历史命中的回合作基线、要求可比输入量并考虑相对下降；实际噪声取决于 `cache.turns` 数据，未做桌面复现。 [`renderer.js:731–744`](../plugins/guard/renderer.js#L731-L744)、[`887–893`](../plugins/guard/renderer.js#L887-L893)
- **P2-01 已恢复仍用旧异常锚告警。** 以最新可比较轮为锚，加滑窗和恢复清退。 [`renderer.js:856–893`](../plugins/guard/renderer.js#L856-L893)、[`911–932`](../plugins/guard/renderer.js#L911-L932)
- **P2-02 Cockpit 不在场时无限重试。** 探测命令可用性、有限指数退避，保留 Guard 独立入口。 [`renderer.js:1345–1380`](../plugins/guard/renderer.js#L1345-L1380)
- **P2-03 每轮读配置并遍历所有历史。** 订阅或焦点触发设置失效，限定历史和每会话扫描窗口，观察表按容量清理。 [`renderer.js:339–441`](../plugins/guard/renderer.js#L339-L441)、[`565–604`](../plugins/guard/renderer.js#L565-L604)、[`1301–1317`](../plugins/guard/renderer.js#L1301-L1317)
- **P2-04 流式失败只认 `ok === false`。** 与轮询共用 `isToolCallFailed`，按回合稳定归因与去重。 [`renderer.js:261–301`](../plugins/guard/renderer.js#L261-L301)、[`2073`](../plugins/guard/renderer.js#L2073)
- **P2-05 事件和过滤操作全量重画。** 告警按 ID 更新，筛选只动列表可见性与按钮状态。 [`renderer.js:2338–2480`](../plugins/guard/renderer.js#L2338-L2480)
- **P2-06 高影响操作运行于 inline。** 当前装载允许触达宿主 DOM；确认 `sessions:abort`、停止动作、浮层挂载和活动事件在隔离宿主中的能力组合，再迁受控表面与 sandbox。 [`plugin.json`](../plugins/guard/plugin.json)、[`loader.ts:15–27`](../web/src/plugin-runtime/loader.ts#L15-L27)、[`renderer.js:1595`](../plugins/guard/renderer.js#L1595)

**三秒上手与状态**：首屏「聊天反复失败或真的不再推进时提醒你」，默认设置附「可检查当前任务」示例。空态区分没任务、没有异常、观测不全。巡检中显示已检查范围和证据更新时间，结果卡解释「最后活动」「连续失败」「等待你确认」并连接会话，读取失败时允许重试单个会话。异常色只给有明确证据的状态。

**目标源树**：`plugins/guard-src/src/` 的 `model/{tool-loop,task-progress,cache}.js`、`services/{scanner,cockpit-link,actions}.js`、`state/{observations,alerts,settings}.js`、`ui/{panel,floating}.js`、`styles/guard.css`。

**独立验证**：直接测导出的 detector，并与 Cockpit 同一套长耗时/纯后台数据。覆盖缺活动、错任务事件、轮询/RPC 超时、审批和明确限流、恢复去告警、冷缓存启动、已恢复高命中、对端卸载及用户放弃巡检。

### kct

`kimicode-plus.kct` 1.0.11 · inline · `renderer.js`、`settings.js`。**价值**：把聊天里的思考段落就地译成中文，可随时切回原文并保留代码。

**代码级优化清单**

- **P1-01 非自定义服务设置保存会关掉隐藏的凭据开关。** 分离可见性与存储值，只提交用户改动的开关，切服务时读回原值。 [`settings.js:180–190`](../plugins/kct/settings.js#L180-L190)、[`246–254`](../plugins/kct/settings.js#L246-L254)
- **P1-02 命中缓存时只标记脏，未调落盘。** 延迟合并命中时间写入，重启后按确切访问时刻淘汰。 [`renderer.js:854–861`](../plugins/kct/renderer.js#L854-L861)
- **P1-03 分片写盘失败清 dirty，flush 可并发。** 单飞 flush，分片成功后再提交索引，确认写入才清 dirty，读时核对缺分片。 [`renderer.js:674–695`](../plugins/kct/renderer.js#L674-L695)
- **P2-01 中英混排被语言阈值误判。** 结合中文字符与拉丁词计量，保留代码片段，增加混排夹具。 [`renderer.js:2287–2298`](../plugins/kct/renderer.js#L2287-L2298)
- **P2-02 自定义服务可选择宽域名与本机端点。** 现有 `net:https` 与固定域声明并存。插件先展示实际发送目标及文本范围，细粒度动态 host 授权、单独确认本机目标、旧服务兼容需核心支持。 [`plugin.json:14–21`](../plugins/kct/plugin.json#L14-L21)、[`renderer.js:1389–1403`](../plugins/kct/renderer.js#L1389-L1403)
- **P2-03 裸 URL 吞结尾标点。** 对括号配平及可剥离标点复核后再划保护范围。 [`renderer.js:1437`](../plugins/kct/renderer.js#L1437)
- **P2-04 译文围栏校验失败仍呈现成功。** 区分目标语言已满足与代码校验失败，保留相关原文片段并给重试。 [`renderer.js:575–582`](../plugins/kct/renderer.js#L575-L582)、[`886–891`](../plugins/kct/renderer.js#L886-L891)、[`1470–1478`](../plugins/kct/renderer.js#L1470-L1478)
- **P2-05 提取只取首个 `pre`。** 目前单段官方 DOM 能工作；宿主混合正文/代码时可能只翻首块。以语义标记优先，唯一纯文本 `pre` 才直接采用，其余提取整段并排除插件自身节点。 [`renderer.js:2376–2384`](../plugins/kct/renderer.js#L2376-L2384)
- **P2-06 清空缓存只清内存，翻译重启可能复现旧值。** 写入空代索引后清老分片，显式失效当前已渲染的翻译和重试引用。 [`renderer.js:80–87`](../plugins/kct/renderer.js#L80-L87)、[`720–731`](../plugins/kct/renderer.js#L720-L731)
- **P2-07 全跳过分支缺签名。** 在早退处写入输入与设置的当前签名，防止冗余重置。 [`renderer.js:420–432`](../plugins/kct/renderer.js#L420-L432)

**三秒上手与状态**：首屏「在思考段落点翻译，随时看原文」，没有思考内容时给支持范围。运行中表示翻译进度、实际服务及是否外发，结果保留原文切换；凭据失效、限流和代码校验失败给各自的处理入口，译文与原文保持可读。

**目标源树**：`plugins/kct-src/src/` 的 `model/{segments,links,language,stream}.js`、`services/{engine,providers,cache-store}.js`、`state/{blocks,settings}.js`、`ui/{thinking-block,popover}.js`、`styles/translation.css`，两个声明入口各构建一次。

**独立验证**：扩 `web/tests/kct-plugin.test.ts` 与宿主入口回归，涵盖内置和自定义服务往返保留凭据、缓存命中重启、分片失败及恢复、中文混排、括号链接、围栏校验与代码/正文共存。

### ledger

`kimicode-plus.ledger` 1.0.3 · sandbox · `frame.js`。**价值**：把聊天里的「我测过了」跟实际命令、执行范围及回执对起来，并导出相关证据。

**代码级优化清单**

- **P0-01 退出状态归属不确定仍能证实测试成功。** 审计用构造回执验证了后台执行和嵌套 shell 的外层成功可误标测试通过。将归属未知降为 `claim_only` 并显示原因，语法树明确区分后台、重定向及包装器，只有能追溯到验证命令的结构化退出状态才允许确认。保留已正确处理的普通分段及管道。 [`frame.js:1219`](../plugins/ledger/frame.js#L1219)、[`1522–1597`](../plugins/ledger/frame.js#L1522-L1597)、[`1656–1739`](../plugins/ledger/frame.js#L1656-L1739)、[`2040`](../plugins/ledger/frame.js#L2040)
- **P1-01 构建目标分类漏掉 Make 测试。** 批审纯函数确认测试目标落入其他；解析 Make 的选项与目标，按测试、检查和构建归类并保存原目标。 [`frame.js:180`](../plugins/ledger/frame.js#L180)
- **P1-02 定向测试被当成笼统结论的证据。** 批审纯函数复现。对任何泛化 test/build/lint 断言核对真实覆盖；只有被声明范围与证据相符才能确认。 [`frame.js:1106`](../plugins/ledger/frame.js#L1106)、[`1599–1641`](../plugins/ledger/frame.js#L1599-L1641)、[`2053–2063`](../plugins/ledger/frame.js#L2053-L2063)
- **P1-03 断言乘以命令数反复解析，翻页全量重算。** 命令入口预解析退出归属和分段，按 `seq` 建索引，翻页重算受新增证据影响的声明。 [`frame.js:1972`](../plugins/ledger/frame.js#L1972)、[`1987–1989`](../plugins/ledger/frame.js#L1987-L1989)、[`2026–2030`](../plugins/ledger/frame.js#L2026-L2030)、[`2990–3019`](../plugins/ledger/frame.js#L2990-L3019)
- **P2-01 导出摘要用全量统计，正文用选中子集。** 摘要由同一选中数据集算出，口径显式标注。 [`frame.js:2237–2261`](../plugins/ledger/frame.js#L2237-L2261)
- **P2-02 模块全局保存仓库 cwd。** 当前同步执行可用，异步化或交错时有隐式耦合。改为函数参数或每次核验的闭包值。 [`frame.js:1942–1945`](../plugins/ledger/frame.js#L1942-L1945)
- **P2-03 日志宽泛报错词可掩盖结构化成功。** 已确认状态归属时优先结构化回执，日志作为注记。缺状态时用启发式并标明。 [`frame.js:92`](../plugins/ledger/frame.js#L92)、[`800–817`](../plugins/ledger/frame.js#L800-L817)
- **P2-04 快照裁剪后展示裁剪前的数量。** 存实际存档的命令与声明数量，明示仅保留 Markdown 等模式。 [`frame.js:2381–2397`](../plugins/ledger/frame.js#L2381-L2397)、[`2817`](../plugins/ledger/frame.js#L2817)、[`3898–3922`](../plugins/ledger/frame.js#L3898-L3922)
- **P2-05 静默刷新重建导出框。** 保留编辑框、选区和内部滚动，命令区域增量渲染。 [`frame.js:2715–2723`](../plugins/ledger/frame.js#L2715-L2723)、[`3963–4027`](../plugins/ledger/frame.js#L3963-L4027)
- **P2-06 勾选复选框就重画整页。** 仅更新勾选集合、计数、按钮可用性。 [`frame.js:3430–3435`](../plugins/ledger/frame.js#L3430-L3435)
- **P2-07 清单的 `ui:main-area` 可收窄。** 当前贡献点是右栏，宿主负责 `commands` 声明式注册。保留打开入口和命令，核对 popout 与右栏后收窄主区权限。 [`plugin.json:17–39`](../plugins/ledger/plugin.json#L17-L39)、[`runtime.ts:345–375`](../web/src/plugin-runtime/runtime.ts#L345-L375)

**三秒上手与状态**：首屏「点开就知道它真的跑了哪些测试」，示例并排展示结果、范围与证据出处。空态说明暂无工具回执，可载入更早记录。运行态显示核对的时间/记录范围。结果用「证据支持／矛盾／证据不足」，失败时允许回源或加载缺页，导出前标清选中范围和已裁剪项。

**目标源树**：`plugins/ledger-src/src/` 的 `model/{shell,command,verdict,claims}.js`、`services/{history,snapshots,export}.js`、`state/{merge,selection}.js`、`ui/{evidence,export-view}.js`、`styles/ledger.css`，构建 `frame.js`。

**独立验证**：扩 `web/tests/plugin-pet-relay-cockpit.test.ts` 相邻用例覆盖后台、嵌套、管道、主验证失败、Make 测试、选中范围和快照裁剪。真实沙箱用有命令结果的隔离会话走查看、翻页、勾选和导出回核。

### model-config

`kimicode-plus.model-config` 1.0.2 · inline · `renderer.js` 主入口与设置。**价值**：在聊天的供应商和模型设置里看当前能力、调整上下文和输出上限并读回校验。

**代码级优化清单**

- **P0-01 整窗观察与逐键全表扫描。** 观察器追踪大范围属性，祖先可见性同步读布局，每行反复扫模型表和行集合。缩小观察区域，输入按行增量更新，快照建立 provider/model 索引与行集合。 [`renderer.js:904–922`](../plugins/model-config/renderer.js#L904-L922)、[`3646–3791`](../plugins/model-config/renderer.js#L3646-L3791)、[`3947–3970`](../plugins/model-config/renderer.js#L3947-L3970)
- **P0-02 私有 DOM 与列序推断可能写错。** 适配依赖官方私有类、按钮翻译和原生 setter。短期稳定识别且无法识别时保留总览入口，长期由宿主提供模型行 ID、语义标记和受控参数同步回调。 [`renderer.js:220–250`](../plugins/model-config/renderer.js#L220-L250)、[`827–855`](../plugins/model-config/renderer.js#L827-L855)、[`924–959`](../plugins/model-config/renderer.js#L924-L959)、[`3561–3568`](../plugins/model-config/renderer.js#L3561-L3568)、[`3837–3857`](../plugins/model-config/renderer.js#L3837-L3857)
- **P1-01 跨面板两种同步事件重复刷新，总览迟到回包毁编辑。** 同源事件去重、每代快照排序、后台更新保留当前草稿和焦点。 [`renderer.js:1448–1494`](../plugins/model-config/renderer.js#L1448-L1494)、[`2489–2490`](../plugins/model-config/renderer.js#L2489-L2490)、[`3158–3172`](../plugins/model-config/renderer.js#L3158-L3172)、[`3972–3994`](../plugins/model-config/renderer.js#L3972-L3994)
- **P1-02 单条、批量写入与建议加载可互相穿透。** 按模型加忙碌互斥，批量涵盖相关项，建议返回前校验草稿身份。 [`renderer.js:1496–1666`](../plugins/model-config/renderer.js#L1496-L1666)、[`1987`](../plugins/model-config/renderer.js#L1987)
- **P1-03 对旧表格与旧行对象继续写读。** 保存回包先校验存活和目标表，重画后从索引重新读行记录。 [`renderer.js:3045–3097`](../plugins/model-config/renderer.js#L3045-L3097)、[`3610–3638`](../plugins/model-config/renderer.js#L3610-L3638)
- **P1-04 输出上限快照分裂、晚注册清理。** 两视图共同维护有界的已知值，能力允许时核心读回作为权威；注册命令前绑定清理。缺字段只在后端省略 `max_output_size` 时出现。 [`renderer.js:1400`](../plugins/model-config/renderer.js#L1400)、[`3155`](../plugins/model-config/renderer.js#L3155)、[`4071–4102`](../plugins/model-config/renderer.js#L4071-L4102)
- **P1-05 同一轮多次算 patch，点开关重建列表。** 每轮缓存 patch 按行投影，按钮原地同步 `aria-pressed` 和摘要。 [`renderer.js:1971–1984`](../plugins/model-config/renderer.js#L1971-L1984)、[`2028–2114`](../plugins/model-config/renderer.js#L2028-L2114)、[`2329–2464`](../plugins/model-config/renderer.js#L2329-L2464)
- **P2-01 抽屉 ID、目录建议和 Token 输入行为分裂。** 用每实例抽屉 ID、共用建议合并，小数 K/M 明示换算后有效范围。 [`renderer.js:6`](../plugins/model-config/renderer.js#L6)、[`531–546`](../plugins/model-config/renderer.js#L531-L546)、[`2654`](../plugins/model-config/renderer.js#L2654)、[`3027`](../plugins/model-config/renderer.js#L3027)、[`3231`](../plugins/model-config/renderer.js#L3231)
- **P2-02 设置总览与抽屉各自维护一套编辑逻辑。** 将识别、差异、校验、建议、字段交互抽为同一模型与表单组件。 [`renderer.js:1984–2114`](../plugins/model-config/renderer.js#L1984-L2114)、[`2613`](../plugins/model-config/renderer.js#L2613)、[`3027–3097`](../plugins/model-config/renderer.js#L3027-L3097)

**三秒上手与状态**：首屏「看这个模型能否看图、思考，以及能读多少内容」，用普通话说明常用字段。无模型给去供应商设置，加载建议时显示来源和当前值。保存确认前列变更，完成给读回值和下次对话影响，失败保留草稿并可重试。

**目标源树**：`plugins/model-config-src/src/` 的 `model/{models,draft,token-size}.js`、`services/{providers,suggestions,host-table}.js`、`state/{store,sync}.js`、`ui/{editor-form,overview,table-drawer}.js`、`styles/models.css`。

**独立验证**：扩 `web/tests/plugin-model-config-table.test.ts` 与 `web/tests/provider-enhance.test.ts`，记录逐键刷新规模、焦点与 IME、旧表格移除、两个抽屉、单条与批量竞态。隔离官方设置真实新增/删除行、换语言和读回。

### monitor

`kimicode-plus.monitor` 1.1.5 · inline · `renderer.js`、`settings.js`，生成源在 `monitor-src`。**价值**：聊天旁边随时看本会话用量、剩余额度与趋势，知道额度还能用多久、何时重置。

**代码级优化清单**

- **P1-01 改写宿主 `localStorage`、`chrome`。** 旁路令 `clear()` 触及宿主键，停用直接删除原有全局。将 shim 作为 vendor 私有依赖注入，清理仅限本插件键，迁移期记录 descriptor 并按拥有者精确恢复。 [`monitor-src/src/host.js:207–210`](../plugins/monitor-src/src/host.js#L207-L210)、[`282–299`](../plugins/monitor-src/src/host.js#L282-L299)、[`320–340`](../plugins/monitor-src/src/host.js#L320-L340)
- **P1-02 小时桶误按 UTC 解析。** 核心返回无时区本地桶，前端拼 `Z` 会错位并影响跨日汇总。按本地日历字段解析，显式 TZ 的旧输入仍正确处理。 [`monitor-src/src/datasource.js:101–108`](../plugins/monitor-src/src/datasource.js#L101-L108)、[`internal/cache/metrics.go:530–560`](../internal/cache/metrics.go#L530-L560)
- **P1-03 非焦点会话事件可切走侧栏。** 接收任意带 session ID 的事件即 `enterSession`。只有焦点切换能改展示会话，其他事件送自己的累计流。条件风险取决于订阅能收到其他会话，应用双会话夹具。 [`monitor-src/src/datasource.js:506–527`](../plugins/monitor-src/src/datasource.js#L506-L527)
- **P1-04 额度耗尽和未知都可能显示空闲。** `EXHAUSTED → waiting → idle`，未知也回 idle。状态表及灯语义分别表达耗尽、未知与空闲，保留观测时点。 [`monitor-src/src/datasource.js:215–219`](../plugins/monitor-src/src/datasource.js#L215-L219)、[`monitor-src/vendor/panel-app/bridge.js:70–76`](../plugins/monitor-src/vendor/panel-app/bridge.js#L70-L76)
- **P1-05 最后一个账户删除时可残留旧行和额度。** 成功空结果定义为权威空并发送；失败保留标记过期的旧值。 [`monitor-src/src/datasource.js:439–456`](../plugins/monitor-src/src/datasource.js#L439-L456)
- **P1-06 隐藏窗仍每分钟请求并刷新余额。** 可见状态驱动数据源暂停和取消 follow-up，恢复合并拉取，余额与侧栏可见及业务需求联动。 [`monitor-src/src/datasource.js:377–384`](../plugins/monitor-src/src/datasource.js#L377-L384)、[`monitor-src/src/main.js:316–330`](../plugins/monitor-src/src/main.js#L316-L330)
- **P1-07 设置页旧快照覆盖面板拖拽。** 按字段保存或 CAS，读最新快照并保留布局、隐藏账号等其他写入，订阅相应配置变更。 [`monitor-src/src/settings.js:200–217`](../plugins/monitor-src/src/settings.js#L200-L217)、[`318`](../plugins/monitor-src/src/settings.js#L318)
- **P2-01 刷新创建新引用使图表短路失效。** 比较内容签名或保留稳定引用，只发变化的范围，分区域重绘。 [`monitor-src/src/datasource.js:291–374`](../plugins/monitor-src/src/datasource.js#L291-L374)、[`monitor-src/vendor/panel-app/bridge.js:438–453`](../plugins/monitor-src/vendor/panel-app/bridge.js#L438-L453)
- **P2-02 账号切换可能恢复另一账号的同会话缓存。** 当前只清数据源。用账号与会话联合键并确认清 bridge 缓存和序列。依赖 bridge 恢复路径，批审未验证真实切号。 [`monitor-src/src/datasource.js:470–493`](../plugins/monitor-src/src/datasource.js#L470-L493)
- **P2-03 多个 vendor 补丁重叠，升级诊断弱。** 聚合可注入适配，记录剩余补丁目的。vendor 锁与按序补丁候选树集中在 [`plugins/build/monitor.mjs`](../plugins/build/monitor.mjs) 的 `verifyVendor`、`verifyPatches`、`buildCandidateTree`，单文件门禁与原子发布由共享 `cli.mjs` 执行；`python3 scripts/test_plugin_builds.py` 做本地回归，CI 经各源树 `bundle.mjs --check` 核对补丁可应用与产物。 [补丁目录](../plugins/monitor-src/patches)
- **P2-04 模块菜单无键盘语义。** 将点击用的 `span` 换成具备选择语义、键盘导航和读屏状态的按钮。 [`monitor/renderer.js:10097–10114`](../plugins/monitor/renderer.js#L10097-L10114)
- **P2-05 侧栏观察范围大。** 缩至标题相关子节点与属性，缓存布局判断，隐藏时不测量。 [`monitor-src/src/main.js:99–108`](../plugins/monitor-src/src/main.js#L99-L108)、[`158–204`](../plugins/monitor-src/src/main.js#L158-L204)

**三秒上手与状态**：首屏「现在用掉多少，什么时候能继续用」，按当前会话、账号和统计周期标清归属。空态分未配置供应商、暂无用量和查询失败。运行中标最后更新时间及刷新中；结果区分可用、耗尽与未知，提示重置时刻。失败保留旧数据及更新时间，可按账号刷新。

**目标源树**：沿用 `plugins/monitor-src/src/`，新增 `model/{status,buckets}.js`、`services/{history,quota,activity,host}.js`、`state/{session,widget-config}.js`、`ui/{mount,tidy,menu}.js`、`styles/sidebar.css`。尽量从注入点收拢 vendor 衔接和补丁，`monitor/` 只接收构建产物。

**独立验证**：用 `web/tests/monitor-plugin.test.ts`、`web/tests/monitor-bundle.test.ts` 与 `node plugins/monitor-src/build/bundle.mjs --check`。覆盖 `TZ=Asia/Shanghai` 跨午夜、后台双会话、切账号同 ID、删除最后账户、全部额度状态、隐藏窗与跨表面布局持久化，热停用后验证宿主全局和侧栏原状。

### notifier

`kimicode-plus.notifier` 1.1.2 · inline · `renderer.js` 主入口与设置。**价值**：离开当前聊天也能收到完成、报错或需要确认的提醒，可选铃声或外部通知渠道。

**代码级优化清单**

- **P1-01 编辑密码框被异步刷新清空，内存草稿与输入分裂。** Vault 回读只更新状态节点，输入值跟未提交草稿一致；Telegram 用 `hasBotToken`、签名用 `hasSecret`，缺凭据记录时清除对应标记。 [`renderer.js:308`](../plugins/notifier/renderer.js#L308)、[`1281–1289`](../plugins/notifier/renderer.js#L1281-L1289)、[`2193–2285`](../plugins/notifier/renderer.js#L2193-L2285)、[`2433`](../plugins/notifier/renderer.js#L2433)、[`2494`](../plugins/notifier/renderer.js#L2494)
- **P1-02 Vault 锁定或未加载时删除配置可能孤立加密凭据。** 确认阶段先核对凭据状态，需解锁时保留渠道，可恢复地完成双侧删除；频道和音频操作加内嵌确认。 [`renderer.js:1945–1971`](../plugins/notifier/renderer.js#L1945-L1971)、[`2486`](../plugins/notifier/renderer.js#L2486)、[`2774`](../plugins/notifier/renderer.js#L2774)
- **P1-03 冷却会吞不同审批，失败通知重复，日志并发写会丢。** 审批按交互去重，失败按回合去重，实际派发后才记冷却；缺事件时戳使用接收时刻并标记估计。审计追加按序合并，与渠道配置分别做字节预算和错误处理。 [`renderer.js:567–637`](../plugins/notifier/renderer.js#L567-L637)、[`1331–1351`](../plugins/notifier/renderer.js#L1331-L1351)、[`1610–1628`](../plugins/notifier/renderer.js#L1610-L1628)、[`1687–1734`](../plugins/notifier/renderer.js#L1687-L1734)、[`1766–1782`](../plugins/notifier/renderer.js#L1766-L1782)
- **P1-04 长驻 Map 和大音频放大主线程成本，清理残留明文草稿。** 对缓存做有界 LRU，避免满载全表扫描；用分块或浏览器原生转换并限制解码/播音并发；从组件和 controller 释放全部草稿明文、音频与引用。 [`renderer.js:488–512`](../plugins/notifier/renderer.js#L488-L512)、[`622–628`](../plugins/notifier/renderer.js#L622-L628)、[`991–1037`](../plugins/notifier/renderer.js#L991-L1037)、[`1191–1195`](../plugins/notifier/renderer.js#L1191-L1195)、[`2969–2988`](../plugins/notifier/renderer.js#L2969-L2988)
- **P2-01 免打扰状态仅随重画变化。** 可见期定时刷新准确的起止边界，卸载清定时器，删确认无消费者的 `syncPreview` 与 `channelDraftSecret`。 [`renderer.js:1905`](../plugins/notifier/renderer.js#L1905)、[`2073–2080`](../plugins/notifier/renderer.js#L2073-L2080)、[`2173`](../plugins/notifier/renderer.js#L2173)

**三秒上手与状态**：首屏「需要你批准或任务结束时提醒你」，空态先试听本地铃声再配置外部渠道，测试通知用独立按钮。运行显示事件、渠道、发送中或免打扰，结果显示送达或被跳过的原因。失败按渠道提示重新测试、解锁或修正配置，公共日志仅展示脱敏信息。

**目标源树**：`plugins/notifier-src/src/` 的 `model/{events,filter,config}.js`、`services/{vault,audio,delivery}.js`、`state/{controller,audit,channels}.js`、`ui/{channels,sounds,audit}.js`、`styles/notifier.css`。

**独立验证**：扩 `web/tests/plugin-notifier.test.ts`，覆盖同窗两个交互、同回合两失败事件、免打扰跨点、音频上限与停止、锁库删除和表单焦点。端到端用测试渠道核对提示音和可读回执，模拟落盘失败与卸载。

### pass

`kimicode-plus.pass` 1.0.2 · inline · `renderer.js`。**价值**：临时让当前会话的少量已选操作自动通过确认，随时能撤销。

宿主审批门禁会重读通行证、验证撤销/过期，并在实际文件系统下约束路径；现有命令语义判定在插件。审计整改要保留路径、会话、授权范围和未知回执边界。 [`internal/plugins/v2.go:2824`](../internal/plugins/v2.go#L2824)、[`2987`](../internal/plugins/v2.go#L2987)、[`renderer.js:2671–2682`](../plugins/pass/renderer.js#L2671-L2682)

**代码级优化清单**

- **P1-01 合法过滤参数被原串元字符检查误拦。** 批审纯函数确认常见测试过滤词触发误拦。统一词法解析和策略，只有在能证明字面参数语义时允许，shell 展开、运算符、重定向、未闭合输入和歧义保持人工审核。 [`renderer.js:677`](../plugins/pass/renderer.js#L677)、[`759`](../plugins/pass/renderer.js#L759)
- **P1-02 Git 规则混合了可验证只读操作和会启动辅助程序的操作。** 批审只验证解析器接受了不应自动批准的配置，实际影响依赖仓库与用户配置。后者始终走人工确认，前者按各命令真实支持的限制和参数校验，逐项建立最小批准表。 [`renderer.js:293`](../plugins/pass/renderer.js#L293)、[`973–999`](../plugins/pass/renderer.js#L973-L999)
- **P1-03 构建/测试工具可能执行项目自带脚本。** 仅按可执行名或子命令分类的规则无法证明可自动批准。把会解释项目配置的操作标成显式确认，界面注明执行范围；只有稳定宿主策略能验证可信项目与内容变化后才考虑进一步自动化。 [`renderer.js:30–44`](../plugins/pass/renderer.js#L30-L44)、[`77–87`](../plugins/pass/renderer.js#L77-L87)、[`864–908`](../plugins/pass/renderer.js#L864-L908)、[`1004–1026`](../plugins/pass/renderer.js#L1004-L1026)
- **P1-04 撤销 CAS 失败后倚赖 `localStorage` tombstone。** 丢失本地键或切换存储域时旧 active 可能恢复。持久化核心可读的撤销记录、对账并拒绝不确定恢复。跨窗口或重启下的强撤销以核心事务为发布前置，不能用无 CAS 的读写模拟。 [`renderer.js:2109–2136`](../plugins/pass/renderer.js#L2109-L2136)、[`2223`](../plugins/pass/renderer.js#L2223)、[`2272–2299`](../plugins/pass/renderer.js#L2272-L2299)、[`3549–3555`](../plugins/pass/renderer.js#L3549-L3555)
- **P2-01 大量自定义规则逐键逐次审批重复解析。** 限数量及 UTF-8 长度，输入防抖，签发时编译并缓存规则，清楚显示拒绝理由。 [`renderer.js:1203–1294`](../plugins/pass/renderer.js#L1203-L1294)、[`1411`](../plugins/pass/renderer.js#L1411)、[`3151`](../plugins/pass/renderer.js#L3151)、[`3231–3244`](../plugins/pass/renderer.js#L3231-L3244)
- **P2-02 每会话轮询重复解析所有撤销 JSON。** 内存索引由受控存储变更、撤销和恢复更新。授权决策仍由核心回读校验。 [`renderer.js:2109–2121`](../plugins/pass/renderer.js#L2109-L2121)、[`2215–2230`](../plugins/pass/renderer.js#L2215-L2230)、[`2409–2416`](../plugins/pass/renderer.js#L2409-L2416)
- **P2-03 倒计时频繁扫 DOM。** 挂载时缓存引用，更新文本和进度，隐藏时降低展示更新频率，实际到期判定不降级。 [`renderer.js:2453–2495`](../plugins/pass/renderer.js#L2453-L2495)
- **P2-04 后台事件重建编辑区。** 使用稳定表单、状态、审计节点，局部更新。 [`renderer.js:3391–3492`](../plugins/pass/renderer.js#L3391-L3492)
- **P2-05 旧宿主缺 CAS 时给出泛化错误并重退避。** 前置能力探测，禁用签发，解释具体缺失。仍能读到旧通行证时显示升级或手动审批状态。 [`renderer.js:2232–2247`](../plugins/pass/renderer.js#L2232-L2247)、[`2839`](../plugins/pass/renderer.js#L2839)、[`web/src/plugin-sdk/index.ts:715`](../web/src/plugin-sdk/index.ts#L715)
- **P2-06 读取到期状态时嵌套重画。** 让读取纯化，过期由状态层合并一次通知。 [`renderer.js:2225–2227`](../plugins/pass/renderer.js#L2225-L2227)、[`2420–2440`](../plugins/pass/renderer.js#L2420-L2440)

**三秒上手与状态**：首屏「在这个会话和目录内，选几类操作临时免点允许」，预览覆盖范围和会运行项目脚本的操作。空态默认无通行证，引导先查看范围再签发。有效期内持续显示剩余时间、范围和撤销按钮，详情能回看每次决定。失败区分审批未知、权限不足、存储未确认与已撤销。

**目标源树**：`plugins/pass-src/src/` 的 `model/{shell-lexer,path,policy,approval}.js`、`services/{guard-store,approvals}.js`、`state/{controller,expiry,revocation}.js`、`ui/{toolbar,panel,audit}.js`、`styles/pass.css`。按[隔离边界](#4-执行隔离与样式边界)验证迁移能力及旧安装状态。

**独立验证**：扩 `web/tests/plugin-pass.test.ts`，以及 `internal/plugins/review_round_final_test.go` 的宿主守卫用例。覆盖字面过滤、未知命令、启动外部程序的规则、项目脚本需确认、软链越界、跨窗撤销、CAS 缺失、超时回执与重启，验证最长权限窗口和输入焦点。

### pet

`kimicode-plus.pet` 1.0.5 · inline · `renderer.js`。**价值**：把任务和审批状态放进桌面小挂件，离开聊天列表也能知道哪个会话需要你。

**代码级优化清单**

- **P1-01 图片/ZIP 导入缺入口预算。** 按文件大小、ZIP 大小与条目数在读取和解码前拒绝超限，基于估算预留 blob 空间，报告逐文件结果。 [`renderer.js:6–10`](../plugins/pet/renderer.js#L6-L10)、[`2353–2445`](../plugins/pet/renderer.js#L2353-L2445)
- **P1-02 解码高像素图集及并发缩略图拉高内存。** 缩略图先降采样，限制总解码像素与并发，释放不可见表面的图像引用。 [`renderer.js:145–146`](../plugins/pet/renderer.js#L145-L146)、[`1614–1633`](../plugins/pet/renderer.js#L1614-L1633)、[`2305–2351`](../plugins/pet/renderer.js#L2305-L2351)
- **P1-03 拖拽被打断后可残留 `dragging`。** pointer cancel、失焦、隐藏与重挂载统一收尾并释放 capture。批审仅确认代码条件，未在真实桌面复现。 [`renderer.js:3254–3258`](../plugins/pet/renderer.js#L3254-L3258)、[`3284`](../plugins/pet/renderer.js#L3284)、[`3432–3442`](../plugins/pet/renderer.js#L3432-L3442)
- **P1-04 已结束交互仍可能显示待审批。** `ended` 命中返回空 ID 占位、滞后的 phase 还能提前返回。以明确取消/结束事件为准，未知交互和已结束交互走不同分支。批审未在真实桌面复现。 [`renderer.js:1267–1273`](../plugins/pet/renderer.js#L1267-L1273)、[`1282–1285`](../plugins/pet/renderer.js#L1282-L1285)
- **P2-01 `idle` 提前返回遮住更新鲜的待审批。** 已确认且未结束的交互优先于滞后 phase；按事件时序合并。 [`renderer.js:1277–1285`](../plugins/pet/renderer.js#L1277-L1285)
- **P2-02 订阅缺失或失败时无自动回读。** 绑定会话且表面可见时低频退避回读，显示观测未实时连接。 [`renderer.js:1419–1432`](../plugins/pet/renderer.js#L1419-L1432)
- **P2-03 每帧检查图集、状态事件又重启动画。** 按 blob 与配置版本缓存网格，循环只在可见性或挂载变化时重启。 [`renderer.js:2639–2663`](../plugins/pet/renderer.js#L2639-L2663)、[`2828–2835`](../plugins/pet/renderer.js#L2828-L2835)、[`2976–2977`](../plugins/pet/renderer.js#L2976-L2977)
- **P2-04 LRU 淘汰可复写所选形象。** 保留活动图集，淘汰只影响解码缓存，按需重解码。 [`renderer.js:1626–1633`](../plugins/pet/renderer.js#L1626-L1633)
- **P2-05 发行图稿与实际入口资源有重叠候选。** renderer 内置形象使用 WebP，按资源声明、引用图、源资产和许可证核对 SVG 后再移出冗余发行文件。`trimFrames` 已有渲染调用，保留并验证裁剪效果。 [`renderer.js:2803`](../plugins/pet/renderer.js#L2803)、[`2838`](../plugins/pet/renderer.js#L2838)、[`4498`](../plugins/pet/renderer.js#L4498)、[artwork](../plugins/pet/artwork)

**三秒上手与状态**：首次「小挂件会告诉你正在跑或等你确认的会话」，提供预览形象和关闭入口。无会话时显示普通闲置样式。点击气泡给对应会话，导入显示文件和进展，成功可立即预览，错误逐文件显示额度/尺寸或格式问题并保留旧形象。

**目标源树**：`plugins/pet-src/src/` 的 `model/{sprite-grid,session,approvals}.js`、`services/{blob,decode,thumbnails}.js`、`state/{runtime,loop,drag}.js`、`ui/{floating,panel,bubble}.js`、`styles/pet.css`。

**独立验证**：扩 `web/tests/plugin-pet-relay-cockpit.test.ts`，覆盖过大单文件与 ZIP、连续解码预算、审批开始/结束乱序、失焦丢 pointerup、隐藏与重挂载、多窗口和选用形象淘汰后持久化。

### planner

`kimicode-plus.planner` 1.0.11 · inline · `renderer.js`。**价值**：把较大的任务先整理成可执行计划，再交给聊天实现，支持本地讨论和网页来源归纳。

**代码级优化清单**

- **P0-01 无错误文案的额度或截断态缺「继续」。** 操作条独立依据状态和 `canContinue` 渲染，错误横幅单独判断，适配返回空 error 的核心形状。 [`renderer.js:3132–3151`](../plugins/planner/renderer.js#L3132-L3151)、[`3162`](../plugins/planner/renderer.js#L3162)
- **P0-02 重试提前解锁，配置迟到回包吞新权限设置。** 运行状态同时依据线程和操作；配置用 epoch 串行提交，在进入新请求前确认最新只读/模式实际生效。 [`renderer.js:2609–2647`](../plugins/planner/renderer.js#L2609-L2647)、[`2700–2729`](../plugins/planner/renderer.js#L2700-L2729)、[`2753`](../plugins/planner/renderer.js#L2753)、[`3172`](../plugins/planner/renderer.js#L3172)
- **P1-01 网页抽取结构丢失、受控输入回填依赖站点、清草稿可能无刷新。** 游离节点走结构化序列化，受控表单适配选定站点输入行为并回读验证，清草稿同步更新整块外框状态。依赖站点具体实现。 [`renderer.js:178–190`](../plugins/planner/renderer.js#L178-L190)、[`500–503`](../plugins/planner/renderer.js#L500-L503)、[`3798–3802`](../plugins/planner/renderer.js#L3798-L3802)
- **P1-02 临时线程清理可覆盖成功结果、归纳高频轮询。** 清理单独处理，不覆盖已完成产出；优先事件，静默才指数退避回读并支持取消。 [`renderer.js:879–923`](../plugins/planner/renderer.js#L879-L923)
- **P1-03 两份草稿同键按字符截断，中文可超 32 KiB。** 分键迁移并按序列化字节限制，保存失败保留输入，显示精确裁剪范围。 [`renderer.js:1155–1158`](../plugins/planner/renderer.js#L1155-L1158)、[`1974`](../plugins/planner/renderer.js#L1974)
- **P1-04 原生网页视图频繁重复 IPC，重挂载可能失联，流式 Markdown 全量解析。** 布局只按实质变化合并同步，重挂载恢复既有视图绑定，流式增量解析，显式使用挂载点所属 `document` 并释放旧视图。 [`renderer.js:1341–1394`](../plugins/planner/renderer.js#L1341-L1394)、[`1584`](../plugins/planner/renderer.js#L1584)、[`3269–3284`](../plugins/planner/renderer.js#L3269-L3284)、[`4226–4259`](../plugins/planner/renderer.js#L4226-L4259)、[`4318–4368`](../plugins/planner/renderer.js#L4318-L4368)
- **P2-01 清单缺可用于懒加载的贡献声明。** 核对主入口、原生视图和热更恢复后登记适合的贡献点，空闲时不立即加载全量规划代码。 [`plugin.json:1–24`](../plugins/planner/plugin.json#L1-L24)

**三秒上手与状态**：首屏「先理清方案，再把确认过的计划发给执行对话」，可以预览一份示例，标「仅讨论／允许改动」与网页来源。空态从说明目标或选择来源开始。运行态展示归纳、生成、等待额度、交接等阶段，结果支持查看来源和确认交接；截断、限流和网页适配失败都保留草稿，给继续或换来源入口。

**目标源树**：`plugins/planner-src/src/` 的 `model/{markdown,plan,handoff}.js`、`services/{site-adapters,browser-sync,planner-api}.js`、`state/{thread,web-summary,drafts}.js`、`ui/{web-pane,local-pane,preview}.js`、`styles/planner.css`。

**独立验证**：扩 `web/tests/planner-plugin.test.ts` 与 `internal/desktop/plugin_window_test.go`，测试无错误但可继续、权限 epoch、页面结构、临时线程清理失败时保留产出、大中文草稿及重挂载。隔离桌面走本地生成、网页预览到交接。

### profiles

`kimicode-plus.profiles` 1.0.2 · inline · `renderer.js`。**价值**：给每个项目保存一套默认模型、子代理和工具权限，换项目能先看差异再套用，少重复配置。

**代码级优化清单**

- **P0-01 UNC 路径归一时漏前缀。** 保留 `//server/share` 的根语义，Windows 不折进其他根，并复核目录边界。 [`renderer.js:145–158`](../plugins/profiles/renderer.js#L145-L158)
- **P0-02 供应商与多段模型 ID 拼接丢首段。** 只去真正与声明供应商匹配的前缀，保留原模型名，和 Agent Config 共用规则夹具。 [`renderer.js:538–544`](../plugins/profiles/renderer.js#L538-L544)
- **P0-03 超时单位、约束、预览和清除回读不一致。** 以宿主 `timeoutMs` 为统一值，编辑支持一致精度/范围，旧数据迁移保值；按统一单位做差异和清空读回，并在人读格式同时显示边界。 [`renderer.js:418–421`](../plugins/profiles/renderer.js#L418-L421)、[`497–505`](../plugins/profiles/renderer.js#L497-L505)、[`747–756`](../plugins/profiles/renderer.js#L747-L756)、[`2284`](../plugins/profiles/renderer.js#L2284)、[`3178–3192`](../plugins/profiles/renderer.js#L3178-L3192)、[`3382–3404`](../plugins/profiles/renderer.js#L3382-L3404)
- **P1-01 4.5 秒提示消失或模型回包毁掉表单。** 通知单独挂载，后台只更新受影响区，保存编辑焦点、滚动、已打开的历史段。 [`renderer.js:1185–1190`](../plugins/profiles/renderer.js#L1185-L1190)、[`1728`](../plugins/profiles/renderer.js#L1728)、[`1747`](../plugins/profiles/renderer.js#L1747)、[`3709–3786`](../plugins/profiles/renderer.js#L3709-L3786)
- **P1-02 方案写入竞态、开关报错吞掉、应用中外部刷新和冲突处理不一致。** 增改删串行化，设置失败解释并回滚，套用时冻结预览，任一域修订冲突停止后续写入并展示已生效范围。 [`renderer.js:1822–1916`](../plugins/profiles/renderer.js#L1822-L1916)、[`2185`](../plugins/profiles/renderer.js#L2185)、[`2347–2355`](../plugins/profiles/renderer.js#L2347-L2355)、[`2574`](../plugins/profiles/renderer.js#L2574)、[`3730–3731`](../plugins/profiles/renderer.js#L3730-L3731)
- **P1-03 初读与两次命令授权后才登记清理。** 启动先绑 cleanup，每个 `await` 后验活，释放迟到的命令/挂载。 [`renderer.js:3798–3918`](../plugins/profiles/renderer.js#L3798-L3918)
- **P1-04 全量重算差异、规则序列化和路径规范化。** 按方案与快照 revision 缓存差异，命中规则一次序列化，提前构建模型索引与规范路径。 [`renderer.js:217–273`](../plugins/profiles/renderer.js#L217-L273)、[`768–793`](../plugins/profiles/renderer.js#L768-L793)、[`2626–2628`](../plugins/profiles/renderer.js#L2626-L2628)、[`3120–3130`](../plugins/profiles/renderer.js#L3120-L3130)
- **P2-01 跨插件 DOM、存储无预算、规则校验和配置权限过宽。** 浮层移至宿主堆叠接口，方案按记录分键并限制扩展字段，忽略缓存限量；复用权限规则解析；只写默认模型的窄权限需核心配合。 [`renderer.js:451–465`](../plugins/profiles/renderer.js#L451-L465)、[`1144`](../plugins/profiles/renderer.js#L1144)、[`1226`](../plugins/profiles/renderer.js#L1226)、[`1494–1507`](../plugins/profiles/renderer.js#L1494-L1507)、[`plugin.json:16–27`](../plugins/profiles/plugin.json#L16-L27)
- **P2-02 自管开关样式，规则无法排序，跨插件单位不同。** 用公开 UIKit，提供键盘顺序调整，与 Agent Config 统一人读超时说明。 [`renderer.js:865–1129`](../plugins/profiles/renderer.js#L865-L1129)、[`2499–2500`](../plugins/profiles/renderer.js#L2499-L2500)、[`3276–3348`](../plugins/profiles/renderer.js#L3276-L3348)

**三秒上手与状态**：首屏「把这套模型和权限存给这个项目，下次打开可一键恢复」。空态主按钮捕获当前设置，预览项给前后变化、应用范围和全局影响。运行逐项展示检查、写入、读回；失败指出冲突或部分成功、对应项及可重试入口。

**目标源树**：`plugins/profiles-src/src/` 的 `model/{path-match,profile-diff,rules,timeout}.js`、`services/{config,storage}.js`、`state/{apply-transaction,editor}.js`、`ui/{panel,preview,banner}.js`、`styles/profiles.css`。

**独立验证**：为已有插件测试加入 Windows UNC、带斜杠模型与小数秒，覆盖外部保存两种冲突、部分成功、事务回读、表单通知期限和存储 413。隔离多项目会话逐个核对入口、套用与撤回显示。

### relay

`kimicode-plus.relay` 1.0.2 · inline · `renderer.js`。**价值**：把长任务拆给不同会话和模型，前一步的结论和证据交给下一步，关键决策先等你看过。普通聊天可保留完整对话上下文；接力可以安排审查模型在独立上下文里重新对照目标和证据。

串行状态机等待阶段完成后推进。模板「规划 → 实现 → 审查」3 步都是 `new_session`，每步创建独立会话；「实现 → 单测修复 → 最终验收」前两步是 `current_session`，最后另开会话。「调研 → 方案 → 编码 → 复核」也有多次新会话。所有内置阶段 `model` 初始为 `""`，只有明确选择才在送入 `handoff.commit` 或 `sessions.send` 时添加 `model`。当前简要上手有示例与门禁说明，运行页有阶段进度、会话链接和输出摘要。用户仍无法在开跑前直观看出上下文切换和各阶段的角色价值，也缺少上步产物、提炼交接包和下步实际输入之间的可视对照。 [`renderer.js:136–245`](../plugins/relay/renderer.js#L136-L245)、[`244–305`](../plugins/relay/renderer.js#L244-L305)、[`2075–2170`](../plugins/relay/renderer.js#L2075-L2170)、[`3174–3238`](../plugins/relay/renderer.js#L3174-L3238)、[`3900–3961`](../plugins/relay/renderer.js#L3900-L3961)、[`3997–4039`](../plugins/relay/renderer.js#L3997-L4039)、[`4589–4657`](../plugins/relay/renderer.js#L4589-L4657)

**代码级优化清单**

- **P0-01 新会话投递采样时间晚于服务端实际开始。** 三个新会话分支都在发送和持久化确认后补采样，缺回执 ID 时严格时间过滤可能丢掉已送达回合。发送前建立基线，优先回执 ID，同源时间或允许已验证容差，新会话只在能归因时匹配首回合。 [`renderer.js:657`](../plugins/relay/renderer.js#L657)、[`931`](../plugins/relay/renderer.js#L931)、[`985`](../plugins/relay/renderer.js#L985)、[`1022`](../plugins/relay/renderer.js#L1022)、[`2090–2114`](../plugins/relay/renderer.js#L2090-L2114)、[`2146–2169`](../plugins/relay/renderer.js#L2146-L2169)、[`2204–2227`](../plugins/relay/renderer.js#L2204-L2227)、[`2755`](../plugins/relay/renderer.js#L2755)
- **P0-02 失败阶段污染上下游引用。** `completeStageResult` 可覆盖 `prevRefs`，重试只改索引。用严格早于当前且成功完成的阶段推导上一跳，保存失败记录用于回看，重试、跳过和恢复统一推导。 [`renderer.js:2550–2557`](../plugins/relay/renderer.js#L2550-L2557)、[`3157–3164`](../plugins/relay/renderer.js#L3157-L3164)、[`3185–3189`](../plugins/relay/renderer.js#L3185-L3189)、[`3202`](../plugins/relay/renderer.js#L3202)
- **P0-03 断点进入 `delivery_unverified` 后只存副本，门禁操作不齐。** 统一挂载恢复运行、历史 ID 与 controller，再显示「查看目标会话」「确认已送达并接着跟踪」「核对后重新投递」。展示重复发送后果，优先把已存在回合关联起来。 [`renderer.js:3553–3606`](../plugins/relay/renderer.js#L3553-L3606)、[`3839–3846`](../plugins/relay/renderer.js#L3839-L3846)、[`3888–3894`](../plugins/relay/renderer.js#L3888-L3894)
- **P1-01 助手消息归属会丢产出。** 首轮过滤也纳入 `user`，只有用户消息带 ID 时无法进入回退；后续使用等价查找存在死分支。先取明确归属的助手文本，再在目标用户消息与下一回合之间有界提取并标出处和可信度。数据来源不足时作为待核对。 [`renderer.js:841–864`](../plugins/relay/renderer.js#L841-L864)
- **P1-02 冷启动仅修第一条历史，漏掉 `dispatching`。** 读索引时扫描所有非终态，恢复为可核对的中断状态，重试前检查原回执。 [`renderer.js:1721–1737`](../plugins/relay/renderer.js#L1721-L1737)
- **P1-03 运行详情和模板可突破单键预算。** 把元数据、阶段、模板独立存储，迁移保留旧数据直到新索引读回。流式产出裁剪须带可回源、可见范围标记，通知保存状态。 [`renderer.js:1132–1187`](../plugins/relay/renderer.js#L1132-L1187)、[`1579–1584`](../plugins/relay/renderer.js#L1579-L1584)
- **P1-04 流式全量扫描/重建、草稿逐键落盘。** 按 turn ID 建消息索引，流式合并处理、终态立即更新，历史与构建器免受进度重画；草稿写入防抖，切换时合并提交。 [`renderer.js:930–1006`](../plugins/relay/renderer.js#L930-L1006)、[`2295–2331`](../plugins/relay/renderer.js#L2295-L2331)、[`4196–4216`](../plugins/relay/renderer.js#L4196-L4216)、[`4764–4902`](../plugins/relay/renderer.js#L4764-L4902)、[`4929–5119`](../plugins/relay/renderer.js#L4929-L5119)
- **P1-05 交接包需要从「纯文本拼接」演进为可审阅的阶段产物。** 当前正常路径拼接目标回合的助手文本，回退路径才可能只取最后一条纯文本，运行输出还受字符截断；下一阶段拿 `prev_output` 文本，无法稳定带上证据和未决项。先用现有 SDK 从可归属消息/步骤提取结构化包，字段包括目标、已定结论、变更文件或定位、验证命令与结果、未决/风险、原会话与回合、截断说明。投递前展示「上步原始产物 → 本次提炼 → 下步实际收到」，允许门禁时确认或补注。不支持的证据标未知。回执后把实际发送版本与模板案存档。按现有可用模型给各阶段默认角色与建议，展示实际选择，仍允许用户留用当前默认。 [`renderer.js:841–864`](../plugins/relay/renderer.js#L841-L864)、[`1031–1066`](../plugins/relay/renderer.js#L1031-L1066)、[`2501–2508`](../plugins/relay/renderer.js#L2501-L2508)、[`2541–2557`](../plugins/relay/renderer.js#L2541-L2557)、[`3997–4039`](../plugins/relay/renderer.js#L3997-L4039)、[`4626–4657`](../plugins/relay/renderer.js#L4626-L4657)
- **P2-01 卸载残留 `storageQueues` 和 `runCache`。** 按生命周期取消迟到写/视图通知，保留已确认的数据，终止后释放运行缓存及无效队列。 [`renderer.js:5212–5278`](../plugins/relay/renderer.js#L5212-L5278)

**三秒上手与状态**：首句「同一个目标，三个独立对话各做一件事，关键步骤由你拍板」，给两种模板的真实流程预览，突出新会话防前序惯性及同会话保留上下文的用途。空态可以填示例，开跑前显示会话策略、模型专长和人工确认点。运行态画「规划会话 → 实现会话 → 审查会话」和复用关系，标实际模型、阶段、回合、耗时、等待原因，并打开相应会话。门禁和结果用上述三栏交接包对比，结果汇总证据位置与未决项。错误明确本步是否已发送、是否正在等用户、哪一步可重试及如何从已有回合恢复。

**目标源树**：`plugins/relay-src/src/` 的 `model/{attribution,templates,handoff-package}.js`、`services/{delivery,history,storage}.js`、`state/{engine,gates,resume}.js`、`ui/{builder,runner,history,handoff-compare}.js`、`styles/relay.css`。

**独立验证**：扩 `web/tests/plugin-pet-relay-cockpit.test.ts` 与 `internal/plugins/review_round_final_test.go` 的既有入口，覆盖三种基线、迟到/缺 ID、只有 user 带 ID、多助手消息、失败重试、断点重启、三阶段大中文包与隐私规则。真实隔离会话分别验证模板 1 的三独立会话与模板 2 的同会话复用后开新会话；选不同模型及清空模型试跑，核对门禁、发出的完整交接包与下一回合所见内容。比较同一个适合分工的试例在单会话和接力中的产出可追溯性与多一步确认的代价。

### scheduler

`kimicode-plus.scheduler` 1.1.3 · inline · `renderer.js`。**价值**：让例行任务在设好的时间自己启动，后来查看每次结果，无需守着聊天手动发起。

**代码级优化清单**

- **P1-01 下次运行预估漏日期、到期和夏令时边界。** 周、日遇未来开始日期直接退出，小时/间隔漏限，已过期一次性任务仍显示，毫秒累加跨 DST 偏移，空周选项回落每天。按日历推进并统一起止裁剪，空周与过期一次性任务返回无下次，逐规则核对核心服务。 [`renderer.js:281`](../plugins/scheduler/renderer.js#L281)、[`346–411`](../plugins/scheduler/renderer.js#L346-L411)
- **P1-02 自动放行的 Git 风险检查可读到旧目录或失败误呈干净。** 提交/试运行绑定输入目录与请求代次，等待最新检查；未知时明确需要按未知工作区状态确认。涉及强制安全门禁时在核心动作验证目录与策略。 [`renderer.js:1112`](../plugins/scheduler/renderer.js#L1112)、[`1141–1145`](../plugins/scheduler/renderer.js#L1141-L1145)、[`2111–2115`](../plugins/scheduler/renderer.js#L2111-L2115)、[`2179–2195`](../plugins/scheduler/renderer.js#L2179-L2195)
- **P1-03 事件每次四路拉取并重建卡片，确认与忙碌态丢失。** 将动作状态提升到任务 ID，合并事件刷新，低频模型/会话数据按需拉取，稳定编辑区和卡片。 [`renderer.js:978–983`](../plugins/scheduler/renderer.js#L978-L983)、[`1009–1011`](../plugins/scheduler/renderer.js#L1009-L1011)、[`2310–2405`](../plugins/scheduler/renderer.js#L2310-L2405)、[`2824`](../plugins/scheduler/renderer.js#L2824)、[`2939`](../plugins/scheduler/renderer.js#L2939)
- **P2-01 提示样式、归档开关文案、目录选择生命周期和表单默认值。** 补正确主题 token，提示跟归档开关同步，目录回包先检查 dialog 仍挂载，`option` 加完再设 value，旧宿主缺事件时按支持能力降级。 [`renderer.js:558`](../plugins/scheduler/renderer.js#L558)、[`1009`](../plugins/scheduler/renderer.js#L1009)、[`1472–1476`](../plugins/scheduler/renderer.js#L1472-L1476)、[`1493–1507`](../plugins/scheduler/renderer.js#L1493-L1507)、[`2677`](../plugins/scheduler/renderer.js#L2677)、[`2718`](../plugins/scheduler/renderer.js#L2718)

**三秒上手与状态**：首屏「让一件重复做的事每天或每周自己跑」，先给只读定时模板和下次执行时刻。空态引导预览一次运行。正在运行显示任务、触发来源和会话链接，结果可查看日志。失败区分权限、目录、计划过期和送达状态，方便修改后试跑。

**目标源树**：`plugins/scheduler-src/src/` 的 `model/{schedule-rule,next-run}.js`、`services/{schedule,workspace}.js`、`state/{store,refresh}.js`、`ui/{task-dialog,task-card,main-view,right-panel}.js`、`styles/scheduler.css`。

**独立验证**：扩 `web/tests/scheduler-plugin.test.ts`，覆盖未来开始、过去一次性、小时/间隔结束、DST 春秋和空周。对目录快速变化、检查超时、事件风暴、重复试跑与删除确认做并发夹具，真实隔离工作区核对保存与运行记录。

### snippets

`kimicode-plus.snippets` 1.0.2 · inline · `renderer.js`。**价值**：把常用提示词和值得保留的聊天片段放进随手用的库，按需插入并预览分享内容。

**代码级优化清单**

- **P0-01 路径和内部地址漏遮。** 批审用空实现 redactor 注入实测了带空格的绝对路径、家目录写法、相对路径、未枚举的根及内网 URL 等五类缺口。对引号、转义与路径上下文做分词，识别内部地址，分享前提示未覆盖范围。 [`renderer.js:136–146`](../plugins/snippets/renderer.js#L136-L146)
- **P0-02 SDK 规则未覆盖若干凭据形态。** 非 HTTP 数据连接串、部分令牌前缀和自由文本凭据在静态规则中缺覆盖，批审未做真实 `createRedactor` 端到端。插件先补本地导出规则与强制预览，宿主 SDK 另发统一规则，分开显示规则命中与人工复核状态。 [`web/src/plugin-sdk/redact.ts:16–25`](../web/src/plugin-sdk/redact.ts#L16-L25)、[`renderer.js:148–155`](../plugins/snippets/renderer.js#L148-L155)
- **P1-01 分享卡承诺「没有密钥或密码」。** 文案改为「未匹配已知敏感模式」，提供复核预览和覆盖说明。 [`renderer.js:849–851`](../plugins/snippets/renderer.js#L849-L851)
- **P1-02 脱敏收藏跳过路径规则。** 按显示给用户的偏好执行路径脱敏，将既有书签迁移为脱敏摘录，恢复旧数据时不丢非敏感字段。 [`renderer.js:240–260`](../plugins/snippets/renderer.js#L240-L260)、[`2123`](../plugins/snippets/renderer.js#L2123)
- **P1-03 搜索每次输入重建全部面板。** 稳定搜索框和标签状态，局部更新结果、保持 IME 与滚动。 [`renderer.js:1049–1062`](../plugins/snippets/renderer.js#L1049-L1062)、[`1627`](../plugins/snippets/renderer.js#L1627)、[`1746–1749`](../plugins/snippets/renderer.js#L1746-L1749)
- **P1-04 小操作重写整个分片库。** 分片以 item ID 为单位，只写变化，使用计数合并落盘，保留已有队列和索引一致性。 [`renderer.js:1122–1145`](../plugins/snippets/renderer.js#L1122-L1145)
- **P1-05 富文本回退覆盖输入框整个 DOM。** 优先接宿主 composer API，过渡期在选区使用受支持插入接口并校验是否真的写入，失败显式提供复制，保留提及、附件与格式。 [`renderer.js:621–644`](../plugins/snippets/renderer.js#L621-L644)
- **P2-01 `<PATH>` 可能被 Markdown 解释为 HTML。** 用可见字面标记或反引号，更新既有测试预期并保持卡片一致。 [`renderer.js:143`](../plugins/snippets/renderer.js#L143)、[`web/tests/plugin-redact.test.ts`](../web/tests/plugin-redact.test.ts)
- **P2-02 密钥命中数按替换标记差值估算。** 由规则替换回调直接报告计数，区分已存在占位与新命中。 [`renderer.js:148–155`](../plugins/snippets/renderer.js#L148-L155)
- **P2-03 dispose 清空 URL 集合后又遍历。** 只遍历一次，用生成 URL 的相应 window/URL 对象撤销后清引用。 [`renderer.js:2742–2750`](../plugins/snippets/renderer.js#L2742-L2750)
- **P2-04 缺可选 `ctx.redact` 时导出抛错。** 宿主能力探测失败时明确展示未完成检查，维持本地安全规则与手动复核，避免无保护地通过分享。 [`renderer.js:923`](../plugins/snippets/renderer.js#L923)
- **P2-05 composer 选择器漏常见 `contenteditable` 形态。** 优先宿主语义根，回退需兼顾非 false 编辑属性、`textbox`、焦点、可见性及宿主框架。 [`renderer.js:546`](../plugins/snippets/renderer.js#L546)、[`556`](../plugins/snippets/renderer.js#L556)

**三秒上手与状态**：首屏「常用提示词存一次，以后点一下插进正在写的聊天」，空态带一条例子。运行态显示搜索匹配、正在写入与分享隐私检查进度，结果给出实际插入位置或预览。失败可复制、重试与复查，加载旧库失败时保持保护，分享预览展示原文到遮盖后内容差异与未确认项。

**目标源树**：`plugins/snippets-src/src/` 的 `model/{redact-rules,excerpt,search}.js`、`services/{chunk-store,composer,clipboard}.js`、`state/{prompts,bookmarks,export}.js`、`ui/{panel,share-card,export-view}.js`、`styles/snippets.css`。

**独立验证**：扩 `web/tests/plugin-redact.test.ts`，测五类路径、连接串和常见凭据的合成夹具，确认真实宿主 redactor、无 redactor、导出与卡片都不会误报通过。另测搜索中文、旧库迁移、接近 32 KiB 档位、失败回滚、textarea 与富文本含附件的真实插入。

### tweaks

`kimicode-plus.tweaks` 1.0.2 · inline · `renderer.js` 主入口与设置。**价值**：把聊天调成顺眼的字号、间距、宽度和配色，每个选项可立即预览与恢复。

**代码级优化清单**

- **P2-01 宽屏依赖猜测类和根变量。** 真实影响依赖宿主 DOM 和父容器；优先语义挂载点与受控样式，预览显示实际命中。 [`renderer.js:338–387`](../plugins/tweaks/renderer.js#L338-L387)
- **P2-02 紧凑与舒展两个间距规则互相覆盖。** 合并成同一设置或确定并显示优先级，组合测试 pad/gap/line-height。 [`renderer.js:441–469`](../plugins/tweaks/renderer.js#L441-L469)、[`490–500`](../plugins/tweaks/renderer.js#L490-L500)
- **P2-03 字号基于 fallback 且只覆盖正文子集。** 基于实测宿主字号或统一容器继承，对标题、表格、代码及正文按预期生效。 [`renderer.js:472–485`](../plugins/tweaks/renderer.js#L472-L485)
- **P2-04 样式节点重建后 CSS 签名仍相同。** 按实际节点文本比较或重置实例签名，真实宿主替换 head 作为条件场景。 [`renderer.js:581–593`](../plugins/tweaks/renderer.js#L581-L593)、[`664–674`](../plugins/tweaks/renderer.js#L664-L674)
- **P2-05 固定白字预设部分对比不足。** 预设和自定义一同用相对亮度选择前景，在浅/深主题验证小字号 WCAG AA。 [`renderer.js:35–126`](../plugins/tweaks/renderer.js#L35-L126)
- **P2-06 清单仅设置/存储，样式可作用宿主全局。** 现有版先收缩到隔离选择器与插件名空间，长期由宿主提供有限主题 token 或受审的受控样式槽。 [`plugin.json:16–19`](../plugins/tweaks/plugin.json#L16-L19)、[`renderer.js:302–335`](../plugins/tweaks/renderer.js#L302-L335)
- **P2-07 与 Monitor 的侧栏整理重复造成关闭一个仍见同效果。** 对同一宿主能力建立共享所有权并显示另一来源，单实现落在稳定宿主契约上。 [`renderer.js:390–439`](../plugins/tweaks/renderer.js#L390-L439)、[`monitor-src/src/main.js:99–108`](../plugins/monitor-src/src/main.js#L99-L108)
- **P2-08 非法或输入一半的色值无反馈。** 保留上次合法颜色，内联提示并可重置。 [`renderer.js:136–140`](../plugins/tweaks/renderer.js#L136-L140)、[`272–281`](../plugins/tweaks/renderer.js#L272-L281)
- **P2-09 任意存储事件重读，宽观察范围引发布局测量。** 按有关键过滤并合并刷新，只观察表头必要节点，隐藏时延期。 [`renderer.js:554–568`](../plugins/tweaks/renderer.js#L554-L568)、[`698–700`](../plugins/tweaks/renderer.js#L698-L700)
- **P2-10 设置预览依赖宿主表单 DOM。** 核对字段支持，缺语义入口时保留已生效值并停预览，长期订阅公开设置值。 [`renderer.js:733`](../plugins/tweaks/renderer.js#L733)、[`758`](../plugins/tweaks/renderer.js#L758)、[`web/src/plugin-runtime/schema-settings.ts:448`](../web/src/plugin-runtime/schema-settings.ts#L448)

**三秒上手与状态**：首屏「聊天更宽、字更大、间距更舒服」旁展示两个字体/宽度选项的即时预览，空态呈宿主默认。显示正在预览还是已保存、作用范围和一键恢复；选择无效或宿主未暴露对应区域时解释原因并保留上一有效外观。

**目标源树**：`plugins/tweaks-src/src/` 的 `model/{palette,contrast,css-plan}.js`、`services/{settings-store,host-style}.js`、`state/activation.js`、`ui/settings-preview.js`、`styles/{density,typography,sidebar}.css`。

**独立验证**：扩 `web/tests/ux-polish.test.ts`，覆盖冲突组合、WCAG、四类内容字号，模拟 head 变更、schema 字段缺失。隔离宿主实际点开宽屏、撤销、切主题及与 Monitor 同开再分别关闭。

### worktree

`kimicode-plus.worktree` 1.0.1 · sandbox · `frame.js`。**价值**：多开聊天处理同一个代码仓库时，看到哪些对话共享目录或碰到同一个文件，提前避免覆盖。

**代码级优化清单**

- **P1-01 路径 key 只去尾部和分隔符。** 多个拼写可能映射同一工作树。以宿主有来源的规范标识匹配软链，按文件系统大小写规则和 `.`/`..` 语义做键归一，显示原始路径；宿主缺权威键时展示覆盖受限。 [`frame.js:348–356`](../plugins/worktree/frame.js#L348-L356)、[`557`](../plugins/worktree/frame.js#L557)、[`580`](../plugins/worktree/frame.js#L580)、[`1657–1660`](../plugins/worktree/frame.js#L1657-L1660)
- **P1-02 覆盖率分母混入归档和无目录会话。** 统计可检查集合，按用户选项列出主动跳过，实际失败/截断才使覆盖受限。 [`frame.js:941`](../plugins/worktree/frame.js#L941)、[`968–987`](../plugins/worktree/frame.js#L968-L987)、[`1581–1598`](../plugins/worktree/frame.js#L1581-L1598)
- **P1-03 20 秒周期加事件整库扫 Git 状态。** 按仓库缓存，用会话变更、手动强刷或有界 TTL 更新，未展示的详情按需取状态，隐藏暂停展示轮询。文件系统级失效信息需时再与核心接口对接。 [`frame.js:4`](../plugins/worktree/frame.js#L4)、[`1300–1322`](../plugins/worktree/frame.js#L1300-L1322)、[`1697–1717`](../plugins/worktree/frame.js#L1697-L1717)
- **P2-01 数字时间戳用 `Date.parse` 变成 0。** 用兼容秒、毫秒与 ISO 的解析规则，按活跃时间截取扫描范围。 [`frame.js:438–439`](../plugins/worktree/frame.js#L438-L439)、[`ledger/frame.js:366`](../plugins/ledger/frame.js#L366)
- **P2-02 仓库匹配 fallback 两支相同。** 明确 common dir 与 worktree ID 的降级规则，归并已匹配结果，覆盖 worktree 部分失败。 [`frame.js:645–654`](../plugins/worktree/frame.js#L645-L654)、[`688`](../plugins/worktree/frame.js#L688)
- **P2-03 用 `dirtyCount` 和列表差推断截断。** 以宿主 `truncated` 标记为权威，折叠目录与逐文件列表分别说明。计数差是否触发取决于宿主输出形态。 [`frame.js:577`](../plugins/worktree/frame.js#L577)、[`955–966`](../plugins/worktree/frame.js#L955-L966)
- **P2-04 每轮重建所有卡，内部文件滚动丢失。** 按 repo/worktree key 局部更新并复用已展开的文件列表。 [`frame.js:213`](../plugins/worktree/frame.js#L213)、[`2332–2417`](../plugins/worktree/frame.js#L2332-L2417)、[`2681–2689`](../plugins/worktree/frame.js#L2681-L2689)
- **P2-05 核对命令贡献的长期保留。** `frame.js` 没手动注册命令，清单贡献仍由宿主按 `commands` 能力注册。保留现有打开入口；若产品明确停用命令入口，同一版本同时移除命令贡献与多余能力。 [`plugin.json:17–39`](../plugins/worktree/plugin.json#L17-L39)、[`runtime.ts:362–375`](../web/src/plugin-runtime/runtime.ts#L362-L375)

**三秒上手与状态**：首屏「看看哪两个对话正在改同一份文件」，配当前仓库与会话示例。空态解释没检测到仓库、暂无第二个会话或暂无冲突。扫描显示仓库数及覆盖范围，结果按共享目录/同文件列会话与分支。失败展示读取错误或扫描截断，支持重试单个仓库或查看源会话。

**目标源树**：`plugins/worktree-src/src/` 的 `model/{path-key,aggregate,coverage}.js`、`services/{workspace,sessions,report}.js`、`state/{scan-plan,cache,prefs}.js`、`ui/{radar,worktrees}.js`、`styles/worktree.css`，构建 `frame.js`。

**独立验证**：扩官方插件既有测试，覆盖 Windows 不同路径拼写、大小写敏感卷、软链、数字时戳、归档/无目录、明确截断与部分 RPC 失败。隔离多仓库/工作树测重复扫描量、隐藏恢复、命令与侧栏入口以及层内滚动。

## 源树和示例

### monitor-src

Monitor 的独立构建源树。运行时风险、验收与模块蓝图统一在 [monitor](#monitor)，修复随后通过共享构建器 `plugins/build/monitor.mjs`（`build/bundle.mjs` 保留三行兼容入口）生成单文件。批审执行过 `node plugins/monitor-src/build/bundle.mjs --check`，报告产物一致。 [维护入口](../plugins/monitor-src/AGENTS.md)

### example-hello

本地示例插件，`kimicode-plus.example-hello` 1.0.0，机抽为 inline、56 JS 行，未纳入 20 个官方插件深审和波次。适合用于发行文件边界、清单入口与生命周期的独立验收。 [维护入口](../plugins/example-hello/AGENTS.md)

## Wave 1–4 改造路线图

主波次是优先启动点。产品引导标准从 Wave 1 开始，每个改版插件同步交付相应首屏和异常状态。需要新宿主契约的事项独立推进，插件能兼容旧核心时可先交付当前契约可承载的部分。

| 波次 | 目标与涉及包 | 纯插件热更可落地 | 需先发核心版 / Host UI 依赖 | 验收关口 |
| --- | --- | --- | --- | --- |
| Wave 1 | 先保关键操作、隐私、核验结论和两项产品反馈。`accounts`、`agent-config`、`cache-guard`、`cockpit`、`guard`、`ledger`、`model-config`、`planner`、`profiles`、`relay`、`snippets` | 修目标、权限、写入基线、恢复门禁及隐私提示。落实 Cockpit/Guard 三层状态与胶囊入口；Relay 先修投递、回合归属、恢复，然后交付模板对照与交接包首版；其余随各包修复做首屏引导 | 核心和宿主并行确定 `NativeTask` 心跳方案、模型表格/账户菜单语义接口、脱敏规则共享与 composer 能力。已有可用接口部分不待新核心 | 正常长任务无红点，纯后台异常可处置；真实隔离验证 Relay 的会话和门禁；危险状态无误确认、无误切对象、无虚假脱敏保证 |
| Wave 2 | 数据、提醒、权限和长驻可靠性。`diagnostics`、`kct`、`monitor`、`notifier`、`pass`、`scheduler`、`worktree`，继续 Wave 1 的存储与轮询项 | 字节预算及分键迁移、超时取消、回执、绑定目录检查、禁止不能证明安全的自动批准、去同 realm 全局替换、布局更新及轮询治理 | 新增强撤销或更细粒度 host 授权、调度服务端强门禁以及文件系统规范 ID 时，兼容核心先发布；缺字段继续降级 | 413、超时、跨窗口、隐藏和并发、重启恢复、时区与换账号矩阵通过；确认沙箱命令与入口能力仍正常 |
| Wave 3 | Relay 深化、信息架构和构建规约扩散，继续全部 20 个统一上手，`pet` 主波次 | 明确角色模型匹配、交接输入/输出对比、日志与证据链；已具备权限的监听做高质量降级。Pet 导入、审批和稳定挂件。各包分批源树拆分、内联 UIKit 与样式作用域 | 消费已先发布的可选心跳字段，兼容无心跳客户端；若需扩展可靠回执或结构化工具证据，先落核心契约并用旧数据验证 | 首次使用者能说明价值、走完示例、读懂等待与结果。每包可独立构建、加载和签名，切换或热更无状态泄漏 |
| Wave 4 | `tweaks` 和剩余隔离、宿主耦合及样式治理 | 收拢字号、间距、主题预览，清相邻重复样式；验证 SDK 已能承载的 sandbox 迁移与最小权限；独立复验各包 | 受控主题 token/DOM 挂载、窄权限与核心审批边界调整在所需宿主或核心发布之后接入。拆包本身可走独立插件通道 | 旧宿主兼容与降级、签名归档一致性、独立窗/主窗状态、真实键盘交互及隔离验证通过 |

核心契约遵循 [架构分层](PROJECT_LAYERING.md) 和 [根级发布契约](../AGENTS.md)。仅适配现有契约的官方插件由独立签名通道热更；新增可由现有核心承载的宿主 UI 适配沿 Host UI 热更契约；新增 Go/KAP 能力或 bootstrap 契约由核心先发布再发依赖插件。默认内嵌包随下次核心版更新快照。发布前每项以实际构建产物和隔离端到端证据作为验收。

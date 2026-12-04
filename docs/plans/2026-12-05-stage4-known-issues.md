# 阶段 4 已知问题与后续事项

本文档记录阶段 4 检查点（`stage4-checkpoint`）冻结时的已知问题，以及后续精简与审查过程中不纳入本轮修复的遗留事项。

## 第 47 轮 GPT 独立复审发现（已冻结）

> 处理结论：**由精简方案取代，不单独修复**（第 2 步统一脱敏移除 `plugins/diagnostics/frame.js` 的手写引号/撇号状态机，第 3 步精简 `plugins/notifier/renderer.js` 移除插件侧自建持久化去重与重发状态）。

以下为第 47 轮 GPT 独立复审发现原文：

> 第 47 轮独立复审确认 **1 项 HIGH 和 3 项 MEDIUM**。
>
> 1. **HIGH · Diagnostics 仍可能把凭据续行写入 MCP 探测错误和 Markdown 报告。** 带引号正文的回归用例已通过，但严格模式仍把正文中的 `, note: failed` 和 `; warning: retry later` 识别为结构化键值续接。用合成输入 `password: 'first\nTAIL:'suffix from the users', note: failed` 验证，探测错误和导出报告均保留了 `TAIL:'suffix`。[严格闭合判断](/Volumes/External/Projects/KimiCodePlus/project/plugins/diagnostics/frame.js:458) · [Markdown 导出](/Volumes/External/Projects/KimiCodePlus/project/plugins/diagnostics/frame.js:4207)
> 2. **MEDIUM · Notifier 等待待投递记录重读时，旧回合可能消耗随后收到的 429 标记。** 实测启动读取失败，旧成功回合触发重读，重读挂起期间收到同会话的新 429。读取恢复后，旧回合发出额度恢复通知，真正对应新 429 的成功回合未发送。延迟回调读取的是执行时的阻塞状态。[延迟回调](/Volumes/External/Projects/KimiCodePlus/project/plugins/notifier/renderer.js:5438) · [清除 429 标记](/Volumes/External/Projects/KimiCodePlus/project/plugins/notifier/renderer.js:5418)
> 3. **MEDIUM · Notifier 会在已投递账本尚未水合时提前清除新 429 标记。** 实测账本启动读取失败，随后重放一个已发送过恢复通知的旧回合。前置检查查不到旧记录，先清除了新 429 标记。派发阶段重读账本后正确拦下旧通知，但真正的新成功回合也未产生恢复通知，最终发送 0 次。[前置账本检查](/Volumes/External/Projects/KimiCodePlus/project/plugins/notifier/renderer.js:5415) · [派发阶段账本重读](/Volumes/External/Projects/KimiCodePlus/project/plugins/notifier/renderer.js:4805)
> 4. **MEDIUM · Diagnostics 的严格闭合规则会截断带数字后项的合法字段。** `password: 'first\n[status: 'all users', 2]` 被处理成 `password: [REDACTED] users', 2]`，丢失字段名和值的开头。内存对照确认，使用非严格闭合判断时同一字段完整保留。[结构尾段与所有格判断](/Volumes/External/Projects/KimiCodePlus/project/plugins/diagnostics/frame.js:476)
>
> 独立重跑 `verify-r14.mjs`，14/14 通过。`git diff --check HEAD` 通过，20 个官方插件目录摘要均与登记值一致。其余全量检查沿用提交方提供的结果。本轮未修改仓库文件。[官方插件摘要](/Volumes/External/Projects/KimiCodePlus/project/plugins/catalog.go:326)
>
> VERDICT: CHANGES_REQUESTED

## 第 1 步排查未纳入本轮的后续事项

以下项目来自第 1 步（DeepSeek 只读排查阶段 4 其余 10 个新插件），本轮仅纳入 `snippets` 脱敏（合并入第 2 步统一脱敏）与 `pass` 通行证双写收口，其余各项留待后续按需演进：

1. **`tweaks` 自定义设置页重绘**：[settings.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/tweaks/settings.js) `plugins/tweaks/settings.js:694-1250`（557 行）重绘了 `settingsSchema` 的 7 个字段并用 `MutationObserver`（`1228-1246`）同步宿主 schema 表单，且 `renderer.js:130-149` 与 `settings.js:533-552` 重复定义配置归一化；涉及可见设置页 UI，留待后续统一收口。
2. **`snippets` 手写分片持久化**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/snippets/renderer.js) `plugins/snippets/renderer.js:2515-2561,2716-2833` 在 32 KiB KV 上手写多代 chunk 分片与旧格式兼容；后续可评估增加 `storage:blob` 能力并改存单 JSON blob。
3. **`profiles` 配置镜像与超长套用状态机**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/profiles/renderer.js) `plugins/profiles/renderer.js:6-8,423-474` 镜像核心 config/agentPool/rules 快照并重复 `validateRulePattern`；`executeProfileApply`（`2838-3342`，505 行 / 123 分支）与 `renderEditorView`/`renderInspectView` 过长，后续拆解并评估差量预设格式。
4. **`pet` 与 `cockpit` 审批多键兜底及 UI 体量**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/pet/renderer.js) `plugins/pet/renderer.js:998-1177`、`3684-3716,4353-4384`、`4141-4723`（`draw` 583 行）及 blob 限额前端重复常量（`6-10,251-259,3125`）；[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/cockpit/renderer.js) `plugins/cockpit/renderer.js:1360-1374,1579-1785,1956-2115,2560-2777` 审批多版本字段兜底与聚合状态机。
5. **`guard` 历史工具解析与右侧快捷设置表单**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/guard/renderer.js) `plugins/guard/renderer.js:322-493,2356-2665,3299-3303` 实时部分可改消费核心 `activity` 流的 `tool.call.started`/`tool.result`；`2314-2354,2899-2999` 与 `settingsSchema` 重复的右侧快捷阈值表单留待后续按 UI 规划决定。
6. **`ledger` 历史消息二次归一化与解析簇**：[frame.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/ledger/frame.js) `plugins/ledger/frame.js:823-1225,1409-2350`（彻底删除旧格式兜底需同步在 `web/src/plugin-sdk/index.ts` 为 `SessionHistoryPage.messages` 补充 `toolCalls` 字段类型）。
7. **`pass` 词法路径预检与命令危险度预判**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/pass/renderer.js) `plugins/pass/renderer.js:1411-1993`（核心 `internal/plugins/v2.go:2818-3043` 已有真实符号链接解析硬门禁，插件侧仅作前置预判）。
8. **`relay` 与 `worktree` 大型聚合/恢复状态机**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/relay/renderer.js) `plugins/relay/renderer.js:838-1044,2413-2911,3190-3555,3845-4092`；[frame.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/worktree/frame.js) `plugins/worktree/frame.js:1670-2152`（`aggregateWorkspaceData` 483 行）。

## 精简后审查记录（MEDIUM / LOW 后续事项）

### 阶段独立审查（GLM `agent-425`，结论：`VERDICT: CLEAN`，0 HIGH / 0 MEDIUM / 4 LOW）

1. **LOW-1 · `pass` 存储键截断可碰撞（fail-closed，无跨会话绕过）**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/pass/renderer.js) `plugins/pass/renderer.js:10-11` 对 `encodeURIComponent(sessionId)` 截断至前 80 字符；若两个超长 sessionId 前 80 编码字符一致会落到同一键导致相互冲突，但核心门禁独立核验 `passId` 无越权风险，后续可改为哈希后缀。
2. **LOW-2 · 失效 `pass.guardState:*` 键与旧插件键残留**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/pass/renderer.js) `plugins/pass/renderer.js:3181` 过期与撤销仅标记 `revoked` 不删除键；后续可增加定时/启动清理超过保留期的已失效键。
3. **LOW-3 · `notifier` 对 `ctx.redact` 缺失静默降级**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/notifier/renderer.js) `plugins/notifier/renderer.js:1850` 在旧宿主缺少 `ctx.redact` 时原样透传摘要（Webhook 出站仍有核心 `notifierShortSummaryForChannel` 兜底）；后续可结合 `minCoreVersion` 强约束或固定占位降级。
4. **LOW-4 · 缺失全部稳定身份字段的事件跨重载不去重**：[renderer.js](/Volumes/External/Projects/KimiCodePlus/project/plugins/notifier/renderer.js) `plugins/notifier/renderer.js:732-753` 在 `turnId`/`requestId`/`streamIdentity`/时间戳全缺时 `dedupeKey` 为空，仅依赖进程内 `seenEventKeys` 去重；后续如桌面事件协议补齐强制序列号可进一步收口。

### 性能优化与重复代码精简独立审查（GLM `agent-441`，结论：`VERDICT: CLEAN`，0 HIGH / 0 MEDIUM / 2 LOW）

> 说明：上方“第 1 步排查未纳入本轮的后续事项”中第 1 项（`tweaks` 合并单入口与去掉重绘 schema 表单）、第 4 项（`pet`/`cockpit` 审批归一化与去除重复 blob 限额校验）、第 5 项（`guard` 活动流事件驱动与去除重复设置表单）、第 6 项（`ledger` 规范 `messages`/`toolCalls` 读取）已在本轮性能优化与精简中完成收口。

1. **LOW-1 · 特权跨 owner 复用的首次验证结果不回填读缓存**：[shared-reads.ts](/Volumes/External/Projects/KimiCodePlus/project/web/src/plugin-runtime/shared-reads.ts) `web/src/plugin-runtime/shared-reads.ts:109-114` 在特权只读动作首次跨插件校验时发起的独立请求未刷新共享条目；1.5 秒窗口内第二个跨 owner 插件首次访问时仍会单独核验一次，语义与安全边界正确，后续可按需优化。
2. **LOW-2 · `host.css` 与 `app.css` 存在少量过渡期重复基础类**：[host.css](/Volumes/External/Projects/KimiCodePlus/project/web/src/styles/host.css) 与完整工作台入口引用的 [app.css](/Volumes/External/Projects/KimiCodePlus/project/web/src/styles/app.css) 仍有少量重复 utility（如 `.sr-only`），对包体影响极小，后续清理独立工作台样式时统一收口。

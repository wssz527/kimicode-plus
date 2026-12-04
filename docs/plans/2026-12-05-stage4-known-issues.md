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

（待第 1 步排查并经确认后补充。）

## 精简后审查记录（MEDIUM / LOW 后续事项）

（待第 2–4 步审查完成后补充。）

# 子代理与权限维护交接

`kimicode-plus.agent-config` 1.0.5（清单名称保持「子代理与权限」，与 `plugins/catalog.go` 和 `web/src/lib/pluginCatalog.ts` 的既有展示元数据一致）是默认内嵌的官方插件，也支持独立签名热更新。最低核心版本为 `0.2.15`，使用 API v2 的 inline 模式。设置页和官方 `agent-permissions` 槽共用同一个 `renderer.js` 产物。

## 职责边界与挂载

- 官方客户端 1.8.0 已在「设置 → 智能体」原生提供子智能体模型池（`secondary_model` 的 `models` / `providers` / `followMain` / `effort` / `rule`）。自 1.0.5 起，本插件**不再挂载 `agent-subagent` 槽**，不再渲染、编辑或提交模型池 `entries` / `defaultModel` / `clearPool`，模型选择完全交给官方原生设置。
- 官方设置槽只挂载 `agent-permissions`，标题「权限规则与危险命令防护」。
- 插件详情设置页（`renderSettings`，经 `entry.settings` 加载）只包含两块：
  1. 子代理运行上限（`pool-section.js` 的 `mountRuntimeLimitsSection` / 兼容别名 `mountSubagentSection`）：`subagent.timeout_ms`（支持小数秒与毫秒，留空传 `clearTimeout`）与 `loop_control.max_steps_per_turn`（1–5000）。保存通过 `agents.pool.set` 只发送 `{ revision, timeoutMs }` / `{ revision, clearTimeout: true }` 或 `{ revision, maxStepsPerTurn }`，绝不携带 `entries`、`defaultModel`、`clearPool`，也不拉取全量模型列表。
  2. 权限规则（`permissions-section.js` 的 `mountPermissionsSection`）：危险命令防护开关与工具权限规则。
- 409 冲突处理：运行上限首次保存遇到 409 时，重新读取一次 `agents.pool.get` 获取最新 `revision`，保留用户正在编辑的 `timeoutText` / `stepsText` 草稿并用新 `revision` 安全重试当前字段 patch 一次（后端不传 `entries`/`defaultModel`/`clearPool` 时不会改动 `secondary_model`）；若最新 `revision` 与已发送的相同或重试后仍冲突，则进入原「版本冲突」提示（对比差异、重新加载或手动确认覆盖）；若重读请求本身失败则提示对应错误并保留草稿。绝不循环重试。
- 命令 `kimicode-plus.agent-config.open`（id 不变）仍打开官方 `"agent"` 页，可直接编辑权限规则；命令 title 在运行时保持「打开智能体与权限配置」（`web/tests/plugin-w1d-fixes.test.ts` 断言），`plugin.json` 的 `contributes.commands` 声明 title 仍为「打开子代理与权限配置」。详情设置页顶部按钮可跳转官方 `"agent"` 设置页。
- Profiles 插件的后台套用/采集仍通过 `agents.pool.get` / `agents.pool.set` 读写配置方案中的子代理池参数，属于后台 API 能力，不受本插件移除模型池 UI 的影响，保持原行为。

## 源码和契约

| 源码 | 职责 |
| --- | --- |
| [`model/`](../agent-config-src/src/model) | `ids.js`（插件与命令 ID）、`models.js` / `rules.js` / `timeout.js`（分别 re-export `plugins/build/shared/` 下的模型选项、规则解析与毫秒超时纯函数）。这四个文件保持现有导出不变；Profiles 源码直接复用 `plugins/build/shared/{models,rules,timeout}.js` 以及自身的 `model/timeout.js` 等模块，相关测试也直接 import 本目录 `model/models.js`、`model/rules.js`、`model/timeout.js`。 |
| [`services/agents.js`](../agent-config-src/src/services/agents.js) | 解析 `agents.pool.get` 和 `agents.rules.get` 响应，适配 `ctx.models.list` 和 `models.list`（`readModels` 保留导出供兼容测试核对，运行上限 UI 不再调用）。 |
| [`state/`](../agent-config-src/src/state) | `pool.js` 保留 `parseIntInRange`、`validateNumberInput`（`host-ux.test.ts` 直接提取）及原有 `validatePoolEntries`、`reorderList` 导出；权限草稿转换、刷新代次、配置变更通知和冲突 banner。 |
| [`ui/`](../agent-config-src/src/ui) 和 [`styles/settings.css`](../agent-config-src/src/styles/settings.css) | 运行上限卡片（超时、单轮最大步数）、权限规则卡片（按界面顺序模拟）与共享控件。 |

`agents.rules.set` 使用草稿首次编辑时的 revision，冲突时可对比最新配置、重新加载或确认覆盖，核心继续校验 revision。模块内直接通知已挂载表面，DOM 和跨窗消息仅携带变更范围，读取继续走核心权限桥。

本目录和 `agent-config-src/` 归本插件维护。目录登记及当前与历史内容摘要按[插件改版同步](../AGENTS.md#插件改版的五项同步)交接给核心所有者（1.0.5 发版时核心需把 `CurrentOfficialDigests` 的 1.0.4 摘要写入历史并更新 1.0.5 摘要；`pluginCatalog.ts` 的 `shortDescription` 仍含旧「模型顺序」表述，需 Host UI 所有者后续同步）。`AGENTS.md` 和 `RELEASE_NOTES.md` 由打包器排除。

## 构建和验证

从仓库根目录执行。构建使用 `web/` 的 esbuild 依赖。

```sh
node plugins/agent-config-src/build/bundle.mjs
node plugins/agent-config-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-agent-profiles-v2.test.js .test-build/web/tests/host-ux.test.js .test-build/web/tests/plugin-stage2.test.js)
go test ./internal/desktop -run 'TestAgents(Pool|Rules)' -count=1
```

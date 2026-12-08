# MCP 与报错排查交接

## 身份卡

| 项目 | 当前值 |
| --- | --- |
| 插件 ID、版本 | `kimicode-plus.diagnostics` · `1.0.3` |
| 发行 | 官方按需签名安装，支持独立热更新（源树见 [diagnostics-src](../diagnostics-src/AGENTS.md)） |
| API、执行模式、最低核心 | `apiVersion: 2`，`sandbox`，`minCoreVersion: 0.2.15` |
| 运行时文件 | `plugin.json`、`LICENSE`、`frame.js` |

## 所有权与禁区

- 本目录负责会话报错、MCP 探测与脱敏报告。禁止手改生成的 `frame.js`，所有代码修改在 `../diagnostics-src/` 完成并经 `node plugins/diagnostics-src/build/bundle.mjs --check` 核验。其他插件、Host UI、`internal/`、`cmd/` 由相应所有者维护。
- 改版按[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)交接。`AGENTS.md` 和 `RELEASE_NOTES.md` 由 `internal/pluginpackage.IsRuntimeFile` 排除，不计入运行时 `ContentDigest` 或 ZIP。
- 沙箱入口是自包含 `frame.js`。宿主以 `srcdoc` 装载，动作与用户触发的复制/导出经 SDK 桥接。[跨层架构蓝图](../../docs/PROJECT_LAYERING.md)

## 契约与跨层耦合

- **声明能力** `ui:entry`、`ui:right-panel`、`sessions:read`、`sessions:history`、`mcp:probe`、`storage`、`commands`（`1.0.3` 已移除未使用的 `ui:main-area`）。实际贡献入口 `diagnostics-panel` 挂在 `right-panel`。
- **核心动作** 直接请求 `sessions.list`、`sessions.view`、`sessions.history`、`mcp.servers`、`mcp.test`、`tools.list`；跳转另走 SDK 的 `ctx.sessions.open`。
- **事件与存储** 动态订阅选中会话的 `session:<sessionId>`，切换时换订阅。探测历史持久化在受 28 KiB UTF-8 预算约束并支持并发 CAS 合并的存储键下（实现见 `../diagnostics-src/src/state/history.js`）。
- **命令** 清单声明 `kimicode-plus.diagnostics.open`，frame 无 `ctx.commands` 注册或调用。
- `internal/plugins/v2.go:2299` 的 `sanitizeMCPTestPayload` 限制探测回包可见字段。插件侧对成功与失败探测、历史与报告统一走 `ctx.redact`，保留这两道边界。

## 代码地图

运行时 `frame.js` 由 `../diagnostics-src/` 构建生成，请到源树维护：

| 源模块 | 职责 |
| --- | --- |
| `../diagnostics-src/src/model/{normalize,errors,timeline,clusters}.js` | MCP/工具规范化、错误分类与指纹、时间线拼接及按目标/根因指纹的多活跃链聚类 |
| `../diagnostics-src/src/services/{probe,report}.js` | 单服务与整批独立超时/取消、真实耗时记录、全路径脱敏及 Markdown 报告 |
| `../diagnostics-src/src/state/{controller,history}.js` | 会话刷新、增量分页、批量探测编排与 28 KiB CAS 探测历史 |
| `../diagnostics-src/src/ui/{dom,mcp-view,failures-view}.js` | 原地 DOM patch（含 `<select>` 选中同步、展开态与报告选区保持） |
| `../diagnostics-src/src/entry/frame.js` | 沙箱入口 `mount` 及测试用纯函数导出 |

## 演进记录与审计闭环

- `1.0.3` 已完成 `diagnostics-src/` 模块化拆分并解决首轮审计与独立复核全部 P1/P2（独立超时与批量取消、按目标/根因指纹多活跃链聚类、全路径脱敏、28 KiB CAS 历史预算、原地刷新保留展开/选区、`<select>` 同步、`retryOf` 保留 `lastAttempt` 及超时耗时记录）。[全量插件优化清单](../../docs/PLUGIN_AUDIT_BACKLOG.md#diagnostics)

## 独立验证命令

从仓库根目录执行，覆盖单文件逐字节构建、Go 目录/沙箱边界与前端全套回归。

```sh
node plugins/diagnostics-src/build/bundle.mjs --check
go test ./internal/plugins -run 'TestSanitizeMCPTestFixedDiagnostics|TestStage4SandboxManifestValidation' -count=1
go test ./plugins -run '^TestOfficialCatalogMatchesCurrentPluginPackages$' -count=1
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-diagnostics-v2.test.js .test-build/web/tests/plugin-redact.test.js)
```

# MCP 与报错排查构建源树交接

## 身份卡

| 项目 | 当前值 |
| --- | --- |
| 对应插件 ID、版本 | `kimicode-plus.diagnostics` · `1.0.3` |
| 构建入口与目标产物 | `src/entry/frame.js` → `../diagnostics/frame.js`（单文件非压缩 ESM，sandbox `srcdoc` 装载） |
| 构建脚本 | `build/bundle.mjs` 兼容入口；由 `plugins/build/config.mjs` 声明目标，共享构建器复用 `web/node_modules/esbuild/lib/main.js`，原子写 + `--check` 逐字节核对 |

## 模块分层

- `src/model/`：`normalize.js`（工具/服务/探测结果规范化）、`errors.js`（分类、指纹与回合去重）、`timeline.js`（时间线提取与分页拼接）、`clusters.js`（按目标与根因指纹维护多活跃簇与并行/重试区分）
- `src/services/`：`probe.js`（单服务与整批独立超时/取消、跳过统计与插件侧全路径脱敏）、`report.js`（Markdown 报告生成与脱敏核验）
- `src/state/`：`controller.js`（会话刷新、增量分页、批量探测编排）、`history.js`（28 KiB UTF-8 字节预算与并发合并落盘）
- `src/ui/`：`dom.js`、`mcp-view.js`（原地更新进度与服务卡）、`failures-view.js`（保留展开态、选区与滚动）
- `src/styles/diagnostics.css`：插件作用域样式，构建期内联
- `src/entry/frame.js`：导出 `mount` 及测试用纯函数

## 维护约束

- 禁止手改 `../diagnostics/frame.js`；改动本目录后执行 `node plugins/diagnostics-src/build/bundle.mjs && node plugins/diagnostics-src/build/bundle.mjs --check`。
- 发行清单 `../diagnostics/plugin.json` 保持 `minCoreVersion: "0.2.15"`、无 `activationEvents`、不扩充权限（`1.0.3` 已收窄移除未使用的 `ui:main-area`）。
- 源树、构建脚本与测试留在发行包外，按[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)同步目录与摘要。

## 验证命令

```sh
node plugins/diagnostics-src/build/bundle.mjs --check
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-diagnostics-v2.test.js .test-build/web/tests/plugin-redact.test.js)
```

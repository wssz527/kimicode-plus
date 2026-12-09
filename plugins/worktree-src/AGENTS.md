# 分支冲突提醒构建源树交接

## 身份卡

| 项目 | 当前值 |
| --- | --- |
| 对应插件 ID、版本 | `kimicode-plus.worktree` · `1.0.2` |
| 构建入口与目标产物 | `src/entry/frame.js` → `../worktree/frame.js`（单文件非压缩 ESM，sandbox `srcdoc` 装载） |
| 构建脚本 | `build/bundle.mjs` 兼容入口；由 `plugins/build/config.mjs` 声明目标，共享构建器复用 `web/node_modules/esbuild/lib/main.js`，原子写 + `--check` 逐字节核对 |

## 模块分层

- `src/model/`：`path-key.js`（权威 canonical ID / 文件系统大小写与点段归一、秒/毫秒/ISO 时间戳解析）、`aggregate.js`（`commonDir`/`worktreeId` 层次归并与冲突汇总）、`coverage.js`（以可检查会话为分母、分项说明跳过与权威 `truncated` 截断）
- `src/services/`：`sessions.js`、`workspace.js`（仓库/工作树查询与按需详情拉取）、`report.js`（Markdown 报告生成）
- `src/state/`：`cache.js`（按仓库有界 TTL 缓存）、`scan-plan.js`（事件驱动刷新与隐藏暂停/恢复合并）、`prefs.js`（面板偏好持久化）
- `src/ui/`：`dom.js`、`radar.js`、`worktrees.js`（按 repo/worktree key 原地更新卡片并保留展开态与滚动）
- `src/styles/worktree.css`：插件作用域样式，构建期内联
- `src/entry/frame.js`：导出 `mount` 及测试用纯函数

## 维护约束

- 禁止手改 `../worktree/frame.js`；改动本目录后执行 `node plugins/worktree-src/build/bundle.mjs && node plugins/worktree-src/build/bundle.mjs --check`。
- 发行清单 `../worktree/plugin.json` 保持 `minCoreVersion: "0.2.15"`、无 `activationEvents`、不扩充权限并保留现有 `contributes` 入口与命令。
- 源树、构建脚本与测试留在发行包外，按[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)同步目录与摘要。

## 验证命令

```sh
node plugins/worktree-src/build/bundle.mjs --check
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-worktree-v2.test.js .test-build/web/tests/plugin-sandbox.test.js)
```

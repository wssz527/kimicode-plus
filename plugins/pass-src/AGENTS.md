# 临时免确认源码

在本目录编辑源码，使用已安装的 `web/` 依赖构建并核对单文件 ESM。生成文件位于 [pass/renderer.js](../pass/renderer.js)。

```sh
node plugins/pass-src/build/bundle.mjs
node plugins/pass-src/build/bundle.mjs --check
```

| 路径 | 职责 |
| --- | --- |
| `src/model/` | Shell 分词、路径候选、逐命令审批策略和审批对象提取 |
| `src/services/` | 核心审批载荷、守卫 CAS、共享撤销记录 |
| `src/state/` | 会话恢复、撤销索引、轮询、到期与审计记录 |
| `src/ui/`、`src/styles/pass.css` | 工具栏、稳定表单、状态和审计节点以及插件局部样式 |
| `src/entry/renderer.js` | 宿主入口和既有公开导出 |

修改同步规则时同时检查 [发行契约](../pass/AGENTS.md#权限和恢复契约)。源码行为用生成产物的 `plugin-pass-v2.test.ts` 核对，包括去掉本地存储后的跨窗口撤销、读目录边界与审批 RPC 回执。

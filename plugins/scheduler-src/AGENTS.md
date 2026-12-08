# 定时任务源码

在本目录编辑源码，使用已安装的 `web/` 依赖构建并核对单文件 ESM。生成文件位于 [scheduler/renderer.js](../scheduler/renderer.js)。

```sh
node plugins/scheduler-src/build/bundle.mjs
node plugins/scheduler-src/build/bundle.mjs --check
```

| 路径 | 职责 |
| --- | --- |
| `src/model/` | 表单规则、预览文案及与 Go 核心对照的本地日期计算 |
| `src/services/` | 任务和运行查询、按需目录列表、工作区检查与取消 |
| `src/state/` | 宿主接线、合并刷新和按任务 ID 保存的操作状态 |
| `src/ui/`、`src/styles/` | 任务编辑器、卡片、主区、右栏和局部样式 |
| `src/entry/renderer.js` | 宿主入口和既有公开导出 |

修改日期和时间规则时对照 [核心 `NextRun`](../../internal/scheduler/schedule.go#L125)。交付使用 `plugin-scheduler-v2.test.ts` 和 `scheduler-plugin.test.ts` 核对生成产物。

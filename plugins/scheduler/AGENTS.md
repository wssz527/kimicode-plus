# 定时任务维护交接

`kimicode-plus.scheduler` 1.1.6 是按需安装的官方 inline 插件，通过签名通道独立热更，沿用签名清单的 `plugins` 分段。`apiVersion` 为 2，`minCoreVersion` 为 `0.2.36`，适用宿主 `1.*`。

## 源码与发行

维护 [scheduler-src](../scheduler-src/AGENTS.md)。运行时包由 `plugin.json`、生成的 `renderer.js` 和 `LICENSE` 组成。版本和内容摘要按[插件五项同步](../AGENTS.md#插件改版的五项同步)交接给目录维护者。

```sh
node plugins/scheduler-src/build/bundle.mjs
node plugins/scheduler-src/build/bundle.mjs --check
```

## 宿主契约

- 清单能力为 `ui:sidebar-nav`、`ui:main-area`、`ui:entry`、`ui:right-panel`、`sessions:read`、`models:read`、`schedule:manage`。主界面由侧栏打开，右栏跟随当前会话。
- 核心 `internal/scheduler` 持久化任务、运行和已读状态。前端按同一日历规则提供预览。目录选择沿用 `ctx.ui.pickDirectory()`，`schedule.checkGit` 为免审批模式的可确认预检。`schedule` 事件合并刷新，缺少订阅时在可见页面使用低频刷新。[规则实现](../../internal/scheduler/schedule.go#L125)
- 保存和试运行核对当前目录对应的 Git 结果。结果未知时必须确认风险。卡片操作按任务 ID 共享，任务刷新保持表单、删除确认及运行状态。

独立验证入口为 `web/tests/plugin-scheduler-v2.test.ts` 和 `web/tests/scheduler-plugin.test.ts`。并行改版用 `work/` 下独立 TypeScript 输出目录。

## 1.1.6 维护要点

从运行记录打开会话时，打开成功后才标为已读。连续点击只处理一次，打开失败保留未读。

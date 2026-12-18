# Monitor 发布包

| 项目 | 当前值 |
| --- | --- |
| 标识和版本 | `kimicode-plus.monitor` · `Monitor`（状态监控）· `1.1.11` |
| 最低核心 | `minCoreVersion: 0.2.30`（宿主 `ctx.assets` 懒加载接口落地版本；核心侧更新门禁拦截更低核心） |
| 发行 | 四个默认内嵌官方插件之一，支持独立签名热更新 |
| API 和执行模式 | `apiVersion: 1`，默认 `inline` |
| 运行时文件 | `plugin.json`、`LICENSE`、`NOTICE`、`renderer.js`、`settings.js` |

`renderer.js` 导出 `activate`，`settings.js` 导出 `renderSettings`。两者和 `NOTICE` 由 [Monitor 构建源树](../monitor-src/AGENTS.md)生成。运行时逻辑和样式请在源树维护，变更后从根目录构建和核对。`AGENTS.md` 和 `RELEASE_NOTES.md` 由发布工具排除在运行时摘要与 ZIP 之外。目录元数据和内容摘要交给核心所有者，见[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)。

```sh
node plugins/monitor-src/build/bundle.mjs
node plugins/monitor-src/build/bundle.mjs --check
```

侧栏通过 `ctx.ui.mount("sidebar")` 仅挂载 Monitor 圆角卡片本体（不附加外置总览条），显示当前会话用量、当前账号额度和各统计窗口的重置时刻。查询失败保留旧数，成功的空余额响应清空已经删除的账户。侧栏与设置共用插件存储，通过配置变更事件同步。宠物渲染由单一状态驱动：空闲静止、回答播放、一次性动作播完即停，折叠/隐藏/失焦/零尺寸统一暂停；Rive 资产经 `ctx.assets` 按需加载。侧栏整理的开关只声明所有权，规则由宿主共享整理总线（`Symbol.for("ekdp.sidebar-tidy.v1")`）应用；该总线与 `ctx.assets` 均为当前发行路径的硬依赖，`minCoreVersion: 0.2.30` 保证安装它的核心同时提供两者。异常宿主缺少 `ctx.assets` 时宠物保持未加载且面板可用，预置的全局 Rive 仅用于旧嵌入面兼容，不替代正式资产接口。核心动作、宿主事件、兼容桥和独立测试入口见[构建源树](../monitor-src/AGENTS.md)。固定插件 ID 继续供旧独立版迁移门禁识别。

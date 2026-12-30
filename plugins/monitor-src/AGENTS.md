# Monitor 构建源树

`kimicode-plus.monitor` 1.1.12 使用 `apiVersion: 1` 和默认 `inline` 模式，是四个默认内嵌官方插件之一，支持独立签名热更新。发布包见 [Monitor](../monitor/AGENTS.md)。本目录与发布包由 Monitor 所有者维护，目录元数据和内容摘要由核心所有者同步。详见[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)。

## 代码入口

| 位置 | 职责 |
| --- | --- |
| `src/main.js` 与 `src/settings.js` | 侧栏和设置入口，管理挂载、订阅及释放 |
| `src/datasource.js` | 读取核心快照并投影成本地桶、额度和会话事件，维护内容签名、取消请求与暂停恢复。旧回归直接以 data URL 加载这个模块，入口保持自包含 |
| `src/host.js` 与 `src/services/globals.js` | 插件私有的浏览器与存储适配、外链打开、旧挂载兼容及属性恢复 |
| `src/state/widget-config.js` | 渲染端与设置端共用存储键、字段合并、CAS 和变更通知 |
| `src/model/status.js` | 将工作状态与额度观测映射为面板文字和灯色 |
| `src/ui/` 与 `src/styles/` | 模块菜单键盘交互、宿主共享整理总线的所有权声明及作用域样式 |
| `vendor/` 与 `vendor.lock` | 锁定上游 v4.0.2 的源码（含 `refresh.js`）、样式与 Rive 资源；`patches` 字段锁定适配补丁的 SHA-256 |

## 运行契约

- `minCoreVersion: 0.2.30`：Rive 懒加载依赖宿主 `ctx.assets`，侧栏整理依赖宿主共享总线（M7），两者均为正式发行路径的硬依赖，更低核心由更新门禁拦截。`src/rive-loader.js` 在缺少 `ctx.assets` 时保留预置 `globalThis.rive` 的旧嵌入面兼容，否则告警并保持面板可用；`src/ui/tidy.js` 缺失总线时同样只作一次性诊断。
- 声明能力为 `metrics:read`、`ui:sidebar`、`ui:settings`、`storage`。核心动作是 `cache.summary`、`cache.history`、`cache.turns`、`quota.balances`。历史响应携带 `timeBasis=local` 时，小时桶使用本地日历字段。旧核心的无标记小时桶按 UTC 转换，显式偏移输入按实际时间转换。
- `activity` 只累积到所属会话。侧栏焦点跟随 `ekd:active-session`，账号切换由 `ekd:account-switched` 驱动，并作废在途快照和桥内会话缓存。侧栏用 `visibilitychange` 暂停周期与补查，用挂载点可见性和模块需求控制余额。`ekd:official-config-changed` 请求重新读取可见的供应商余额。
- 设置与侧栏通过 `ekdp-monitor-storage-changed` 同步 `kimi-statusbar.config` 和 `kimi-statusbar.mini`，优先用 SDK CAS 合并所属字段。浏览器适配只持久化 `kimi-statusbar.` 和 `kcm.` 前缀，在具备原生 Chrome 对象的宿主中以私有依赖接入。旧嵌入面按原始属性描述符管理兼容桥；清除操作只清本插件键。保留语言、宠物位置与旧日用量键以兼容迁移。
- v6 布局沿用原 `quotaWeek` 的顺序、可见性、进度和重置格式。第二个额度条依次取月总额、代码月额、周额度，按实际窗口显示标签和进度。仅在旧布局固定区末尾的成对额度条自动改为半宽。
- 官方旧版迁移继续通过 `internal/monitormigration` 的固定插件 ID 避免重复挂载。

## 构建与补丁

上游升级前保持 `vendor/` 和 `vendor.lock` 的文件集合与哈希一致；`vendor.lock` 的 `patches` 字段同时锁定适配补丁的 SHA-256，改动补丁必须同步更新清单。桌面适配写在 `src/`，接触上游内部状态或渲染点时才修改 `patches/`。补丁按文件名顺序应用到临时副本。

| 补丁 | 作用 |
| --- | --- |
| `0001-pet-lifecycle.patch` | 私有 Rive 实例、单一状态驱动的宠物渲染生命周期（空闲静止、有限播放停止渲染）与挂载/可见/焦点/折叠/零尺寸统一门控 |
| `0002-render-updates.patch` | 帧合并、绘制暂停、外部账户读数与安全数据链接 |
| `0003-widget-config-and-menu.patch` | 配置和 Mini 模式钩子、键盘菜单、编辑模式清理 |
| `0004-bridge-session-and-refresh.patch` | 会话快照及账号隔离、权威历史、重放去重与桥生命周期 |
| `0005-rive-low-power.patch` | Rive WebGL 上下文 `powerPreference` 降为 `low-power` |
| `0006-widget-tidy-removal.patch` | 移除上游侧栏整理开关的实现，整理改走宿主共享总线 |
| `0007-compositor-css.patch` | 移除 `ksb-sidebar-tidy` 规则；宠物球与指示元素改相对位移、去合成滤镜 |
| `0008-render-dirty.patch` | 绘制暂停期间合并脏标记，恢复可见时按需补绘 |

从仓库根目录用已安装的 `web/` esbuild 生成。`monitor-src/build/bundle.mjs` 保留兼容入口，实际专用流程位于 `plugins/build/monitor.mjs`，与普通插件共享单文件门禁和原子写入。`renderer.js`、`settings.js` 和 `NOTICE` 先写临时文件再逐个原子替换，`--check` 校验锁文件（含 `patches` 补丁哈希清单）并逐字节比较三份产物。产物 CSS 不允许再出现 `ksb-sidebar-tidy` 规则（整理已移交宿主共享总线）。

```sh
node plugins/monitor-src/build/bundle.mjs
node plugins/monitor-src/build/bundle.mjs --check
```

锁文件规则：改动 `patches/*.patch` 必须同步更新 `vendor.lock` 的 `patches` 哈希；`scripts/sync-monitor-upstream.mjs` 在上游同步写回锁文件时按 `patches/` 目录现状重算该清单（不接纳、不生成、不改写补丁，漂移只进报告）。构建器入口 `build/bundle.mjs` 在 M10 共享构建器落地后是兼容 shim，真正的断言（tidy 拒回流、verifyPatches）在 `plugins/build/monitor.mjs`。

验收边界（如实）：新入库的 unified diff 补丁文件（0006/0007/0008 等）的空上下文行会带尾随空格，`git diff --check` 会如实报告这些条目——这是 diff 格式固有形态（0001 当年入库时同样如此），不是功能问题。M9 分支 tip 上单独运行 `node plugins/monitor-src/build/bundle.mjs --check` 会因旧 tidy 存活断言报 `0 -> 0`，必须叠加 M10 的 `plugins/build/monitor.mjs` 双态断言才通过——单分支不宣称构建通过，M9 合并后须紧接 M10。

用临时目录中的 tsconfig 继承 `web/tsconfig.test.json` 并指向独立 `outDir`。包含 `web/tests/monitor-lazy-audit.test.ts`、`web/tests/plugin-monitor-v2.test.ts`、`web/tests/monitor-bundle.test.ts` 和 `web/tests/monitor-plugin.test.ts`。从 `web/` 运行编译后的 `node --test` 入口，新增套件至少跑一次 `TZ=Asia/Shanghai`。时区兼容回归同时在 `TZ=Asia/Shanghai` 与 `TZ=UTC` 执行。运行后清理该任务的临时 tsconfig 与输出目录。

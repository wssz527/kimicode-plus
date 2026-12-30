# 任务接力维护交接

- `kimicode-plus.relay` 1.0.9 是支持独立签名热更的按需安装插件。`apiVersion: 2`，清单缺省 `executionMode` 表示 `inline`，`minCoreVersion: 0.2.38`，`hostVersions: ["1.*"]`。
- 运行时文件为 `plugin.json`、`renderer.js`、`LICENSE`。`relay-nav` 打开主区，`relay-panel` 打开右侧面板，`kimicode-plus.relay.open` 打开主区。维护源码在 [`../relay-src/`](../relay-src/)。Host UI、核心及其他插件由各自所有者维护。
- 目录元数据与 `CurrentOfficialDigests` 按[五项同步](../AGENTS.md#插件改版的五项同步)交给核心所有者。`AGENTS.md` 与 `RELEASE_NOTES.md` 由归档规则排除，发布工具另外读取发布说明。

## 代码地图

| 路径 | 责任 |
| --- | --- |
| [`src/model/templates.js`](../relay-src/src/model/templates.js)、[`model-match.js`](../relay-src/src/model/model-match.js) | 内置模板、提示词变量、按可用模型目录预选角色，保留明确的默认模型选择 |
| [`src/model/attribution.js`](../relay-src/src/model/attribution.js)、[`handoff-package.js`](../relay-src/src/model/handoff-package.js) | 回合归属、助手消息索引、交接包、实际提示词和最近完成阶段引用 |
| [`src/services/delivery.js`](../relay-src/src/services/delivery.js)、[`sessions.js`](../relay-src/src/services/sessions.js) | 发送前采样，回执与队列核对，会话订阅与轮询。新会话优先 `handoff.commit`，没有该 SDK 时用 `sessions.create` 和 `sessions.send` |
| [`src/services/storage.js`](../relay-src/src/services/storage.js)、[`storage-budget.js`](../relay-src/src/model/storage-budget.js) | UTF-8 字节预算，分键、旧键迁移、草稿防抖和生命周期清理 |
| [`src/state/engine.js`](../relay-src/src/state/engine.js)、[`gates.js`](../relay-src/src/state/gates.js)、[`resume.js`](../relay-src/src/state/resume.js)、[`store.js`](../relay-src/src/state/store.js) | 单控制器串行执行、门禁、恢复历史、模板与环境数据 |
| [`src/ui/`](../relay-src/src/ui/)、[`src/styles/relay.css`](../relay-src/src/styles/relay.css)、[`src/entry/renderer.js`](../relay-src/src/entry/renderer.js) | 首屏对比、执行预览、运行与历史时间线、交接三栏、右侧面板和宿主生命周期装配 |

## 宿主和存储契约

- 能力为 `ui:sidebar-nav`、`ui:main-area`、`ui:right-panel`、`ui:entry`、`sessions:read`、`sessions:send`、`handoff`、`models:read`、`metrics:read`、`storage`、`commands`。监听 `session:<id>` 与宿主的活动会话、附着变化事件。沿用对话优先取最近成功会话，其次取启动时的基准会话，无可用会话时新建。
- 模板和阶段仅在显式选择时保存 `effort`，新会话的 `handoff.commit` 或分步 `sessions.create`、`sessions.send` 通过 `thinking` 传递。模型配置、附着或账号变化时重新读取目录。核心校验模型目录并回读目标会话配置。`SESSION_EFFORT_NOT_SENT` 表示发送前校验未通过，保留阶段与目标。投递结果未知时等待核对，恢复追踪跳过投递。
- 投递前保存基线和待核对状态，收到回执后保存回合、提示词或消息 ID。已有明确回合优先关联，仍无法核实时由用户确认追踪或重投。宿主未提供实际执行模型时显示已配置模型和未知说明。
- 索引键为 `relay:history:index:v1` 与 `relay:templates:index:v1`。详情为 `relay:run:<id>:meta` 加 `relay:run:<id>:stage:<idx>`，模板为 `relay:template:<id>`。更新时使用 `:alternate` 槽，索引或元数据指向已提交的槽。单键预算为序列化后 28,000 UTF-8 字节。
- 兼容 `relay:run:<id>`、`relay:templates:v1`，新记录与索引读回确认后清理旧键。草稿 `relay:draft:v1`，新手引导 `relay:guideDismissed:v1`。历史阶段的截断内容可用原会话核对。

## 构建与验证

从根目录运行，使用 `web/` 已安装的 esbuild。发布只带单文件产物，宿主能通过 Blob URL 导入。

```sh
node plugins/relay-src/build/bundle.mjs
node plugins/relay-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-relay-v2.test.js)
(cd web && node --test --test-name-pattern='^relay ' .test-build/web/tests/plugin-pet-relay-cockpit.test.js)
```

## 1.0.9 维护要点

右栏新增「交给新会话」。可填写或粘贴交接正文，按需读取来源标题和目录，预览并确认后才发送。保留原多阶段接力。 新会话采用 `normal`，正文、字节数、来源与目录须在确认前复核。

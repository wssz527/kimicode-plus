# KimiCode+ 全面插件化与架构演进正式执行方案（2026-12-02）

## 1. 基线与核心目标

- **代码与宿主基线**：`KimiCode+ v0.2.14`（提交 `3e14029`）、官方宿主 `Kimi Code 1.5.1`（KAP 与前端实查证据留存于 `work/kap-audit/`）、官方插件通道 `plugins-latest`（`kct@1.0.9`、`monitor@1.1.3`、`planner@1.0.8`、`scheduler@1.1.1`）。
- **核心目标**：
  1. 在不破坏旧版本在线自更新与数据安全的前提下，收敛 Go 核心为极简微核，建立「签名 UI 资源包独立热更新」能力，减少官方客户端改版对核心发版的耦合。
  2. 将现有核心内置增强全部改造为可按需安装、停用、彻底卸载并支持失败回滚的官方插件，补齐双执行模式（受信任同页 DOM 增强 + 面板类 `sandbox iframe` 隔离）。
  3. 建立 Monitor 上游半自动候选 PR 同步流水线（脚本负责巡检、干净临时树适配与门禁测试；人工负责审阅、补适配与签名发版）。
  4. 补齐官方 KAP 协议层的核心封装缺口，按查重后的清单分批交付真正无重叠的高价值插件。

### 明确非目标（经 Kimi Code 1.5.1 源码实查排除或暂缓）

| 类别 | 排除 / 暂缓项 | 排除依据（已核实） |
| --- | --- | --- |
| **直接取消（官方已覆盖）** | 回合时间轴与上下文热力图（Turn Timeline） | 实验室「上下文用量（`settings.lab.contextInspector`）」已按 8 类角色拆分上下文占比并逐条展示模型输入，内置压缩按钮；单轮改动与回退已有 `turn-diff` 与 `/undo`。 |
| **直接取消（官方已覆盖）** | 原生插件管理面板 | 设置页「插件（`settings.tabs.plugins`）」已自带插件市场、我的插件、自定义安装（zip/GitHub/本地目录）、启停、更新、卸载与 OAuth 授权。 |
| **直接取消（官方已覆盖）** | 离座远程审批机器人 | 设置页「远程控制（`settings.tabs.remoteControl`）」已支持手机扫码远程控制智能体与处理审批，带多设备管理与重启恢复。 |
| **直接取消（官方已覆盖）** | 基础系统提示音 / 单独命令面板 / 原始帧抓包器 | 通用设置已有 `notifySound`；`mod+k` 已被原生全局会话搜索占用；调试模式已有 `panel.tabs.inspector` 抓取 REST/WS 帧。 |
| **直接取消（架构收敛）** | Claude Code / Codex 三格式互转层与通用市场 | `kimi` CLI 已自带 `/import-from-cc-codex` 且 Kimi Code 有原生 `kimi.plugin.json` 体系，避免长期维护平行转换层。 |
| **直接取消（安全边界）** | Monitor 无人值守自动签名发版 | 官方 Ed25519 私钥与数据语义正确性必须人工把关，严禁上游 tag 直接触发自动签名发布。 |
| **暂缓评估** | Diff 行内批注审阅台、会话分叉树、Hooks 执行日志、变更影响地图、CI 失败交接、Shadow Git 回退、自动 Model A/B 评分 | 原生 Diff 已支持划词评论回填；`/fork` 不在 API 暴露父链；Hooks 无执行日志帧；其余项投入产出比偏低或风险高。 |

---

## 2. 多代理协作、模式选择与前置门禁

### 2.1 多代理分工规范

本方案在全部四个阶段执行过程中，严格按以下分工调度子代理（均为后台运行，阶段衔接与最终整体回归由主会话把关）：

| 角色 | 指定模型 | 职责边界 |
| --- | --- | --- |
| **主会话** | 主模型 | 整体规划、任务拆解、跨子代理编排、跨阶段依赖核对，以及每次合并发版前的最终整体回归验收。 |
| **调研类** | DeepSeek（`magpie/group/deepseek-v4-1-flash`） | 只读代码读取、官方客户端与 KAP 协议对照、上游仓库变更差异调研、根因探查与可行性摸底。 |
| **非 UI 执行类** | GLM（`magpie/group/glm-5-3-flash`） | Go 核心业务逻辑、SQLite 迁移与空间治理、KAP 协议封装、插件生命周期与安全原语、同步脚手架/CI 工作流、后端单元测试与构建验收。 |
| **UI 执行类** | 4N（`magpie/auto/gemini-4-neon`） | 前端与原生 UI 界面、共享组件套件与设计变量、DOM 契约与插槽引擎、插件面板与设置页、交互与排版动效实现。 |
| **阶段性独立审查** | GPT（`magpie/group/gpt-6-2-sol`） | **仅在每个阶段里程碑收口时执行一次完整独立审查**（仅提供本阶段需求、完整 diff 与验证证据，不附主会话倾向结论）；日常小改动与单点修复不频繁拉起审查。 |

### 2.2 协作模式选择原则（普通模式 vs Tower vs Swarm）

- **阶段 1 与阶段 2：优先采用普通模式（主会话 + 后台子代理）**。Go 核心与基础设施改动存在耦合，普通模式更契合“仅在阶段收口交 GPT 审查”的节奏，减少不必要的分支 rebase 与重复审查开销。
- **阶段 3 与阶段 4：推荐开启 Tower 模式**。拆出的官方插件与新插件在 `plugins/<name>/` 下目录天然隔离，适合按独立 worktree 并行开发，每批插件由 GPT 独立审查后 `TowerMerge` 合并。
- **全阶段不启用 Swarm 模式**。本项目瓶颈在于协议契约、安全事务和分批验收，Swarm 会成倍放大 token 消耗并增加整合冲突。

### 2.3 独立 Kimi Code 实例与宿主版本前置门禁（Pre-Flight Check）

每个阶段启动前，以及每次拉起独立 Kimi Code 实机验收（`--host-profile` / `--user-data-dir`）前，必须先完成三项核对：

1. **官方宿主版本优先同步**：检查本机 `/Applications/Kimi Code.app`（及 `~/.kimi-code/bin/kimi`）是否有可用更新。若官方 Kimi Code 已发布新版，先更新到最新版，并由 DeepSeek 复查受影响的 DOM 契约和 KAP 接口变化，再继续开发与验收，避免在旧版上重复适配。
2. **隔离测试核心必须为最新构建**：启动隔离验收环境前，先清理 `work/` 下遗留的旧测试核心与宿主进程，强制使用当前最新构建的 `./dist/enhanced-kimi`，并核对 `/enhance/v1/health` 返回的版本号与构建摘要。
3. **日常常驻核心与开发验收隔离**：开发和隔离验收一律使用 `work/` 下的独立 `--data-dir`、`--host-profile` 与 `--kimi-home`，不触碰日常配置；待阶段正式发版并完成线上核验后，再同步更新本机常驻核心。

---

## 3. 目标架构（四层清晰边界）

1. **极简 Go 微核层（不可拆）**
   - 双端原生接入与保活（macOS / Windows 主进程桥与 Windows CDP）、完整 KAP 客户端与帧解析、安全事务原语（按 `pluginId` 隔离的凭据保险库、多账号原子切号与回滚、审批/中断/续跑、受控网络代理）、Ed25519 验签与核心自更新。
2. **签名 UI 资源包层（独立热更新通道）**
   - 复用 `plugins-latest` 签名链路发布独立 `host-ui` 资源包，承载 DOM 契约探针、插槽引擎、共享 UI 组件套件和插件宿主运行时。
   - 统一 macOS 与 Windows 三条注入路径的资产加载器：验签通过且满足 `minCoreVersion` 时加载外部 UI 包，失败或版本不匹配自动回退二进制内嵌版；`bootstrap.js` 主进程桥与 Go 协议变更仍走核心发版。
3. **单进程按需服务层**
   - 保留 `cache`、`quota`、`scheduler`、`planner`、`recovery` 于单 Go 进程内；后台任务的运行生命周期由持久化任务与在途请求决定，不被前端面板关闭误杀。
   - 历史独立工作台模块按“空 `READY` 占位 → 跨一到两个核心版本 → 彻底删除”平滑退役，避免触发 `internal/updater/supervisor.go:808` 的健康检查回滚门禁。
4. **全员可装卸插件层**
   - 现有 4 个官方插件 + 迁出的 4 个原内置功能 + 新插件矩阵，统一走 `plugins-latest` 官方签名目录，支持首次在线安装、热更新、失败自动回滚与彻底卸载。
   - 双执行模式：需要改写官方 DOM 的受信任插件留在同页运行；纯面板插件（右侧面板、主区整页、设置页）支持运行在 `sandbox iframe` 中通过消息桥调用 `ctx`。

---

## 4. 四阶段详细执行计划

### 阶段 1：止血修复、数据库治理与 Monitor 半自动同步

**目标**：清除已确认的安全与运维隐患，治理 `enhancement.db` 体积，完成智谱额度修复与 Monitor `v3.8.1` 同步及半自动候选流水线，并以 `bridge` 验证旧模块平滑退役路径。

| 任务 | 负责代理 | 关键改动与涉及文件 |
| --- | --- | --- |
| **1.1 插件凭据命名空间隔离** | GLM | 修改 `internal/plugins/credentials.go:57,95,128` 与 `internal/plugins/netproxy.go:169`，将插件凭据键改为 `plugin:<pluginId>:<name>`；对存量 `kimicode-plus.kct` 等旧裸名提供读取兼容与首次写入迁移；在 `UninstallWithOptions` 选择删除数据时同步清理该命名空间凭据。 |
| **1.2 插件卸载清理错误可见** | GLM | 修复 `internal/plugins/manager.go:1018-1026` 中 `_ = storageClear(...)` 与 `_ = saveRecord(..., tombstone: true)` 静默吞错问题，确保清理失败有明确错误返回、活动日志记录与可重试状态。 |
| **1.3 `enhancement.db` 体积与留存治理** | GLM | 在 `internal/storage/storage.go:65-70` 启用增量空间回收配置；在 `internal/cache/store.go:352-356` 为 `cache_steps` 增加保留窗口/上限裁剪后的受控 `incremental_vacuum` 或低峰压缩，解决空闲页长期不归还（本机实测 75.74 MiB 中 31.27 MiB 为空闲页）的问题。 |
| **1.4 核心智谱额度数字单位修复** | GLM | 修复 `internal/quota/parsers.go:152-185` 的 `planWindowLabel`，识别智谱数字单位编码（`3=小时、5=月、6=周`），修正周额度误标 `5h` 的问题并补充单测。 |
| **1.5 Monitor 解耦、同步 `v3.8.1` 与半自动候选 PR 流水线** | DeepSeek（上游差异调研）→ GLM + 4N（样式微调） | ① 清理 `plugins/monitor-src/vendor/` 6 个本地改过的文件（宿主 CSS 迁至 `src/override.css`，外链点击委派至 `src/main.js`，极少量内部钩子抽为显式可测适配点）；<br>② 修正 `plugins/monitor-src/src/datasource.js:190` 月度套餐映射到 `monthTotal`/`monthCode`（对齐 `vendor/quota-plans.js:2`）；<br>③ 解除 `plugins/monitor-src/build/bundle.mjs:68-84` 对中文注释标题和固定规则数的脆弱切片依赖；<br>④ 同步上游 `bfjnbvf/kimi-code-monitor` 至最新正式版（当前 `v3.8.1`，桌面宠物独立成后续插件，不塞进 Monitor）；<br>⑤ 新增 `scripts/sync-monitor-upstream.mjs` 与定时只读 GitHub Actions 工作流：拉取上游正式 tag SHA → 在干净临时树套用适配层 → 生成变更/新增文件/外联审计摘要 → 执行 `bundle.mjs` 与 `web/tests/monitor-plugin.test.ts` → 自动开候选 PR（**任务不持有签名私钥与 CNB Token**，由人工审阅合并后再触发 `release-plugins.yml`）。 |
| **1.6 `bridge` 模块空 `READY` 占位退役** | DeepSeek（调用面核查）→ GLM | 先核查全仓与验收脚本对 `bridge` 路由的依赖，再在 `internal/server/server.go:171` 停止 `bridge` 旧路由与实际初始化，保留模块 ID `bridge` 为零开销 `READY` 占位，为下个版本彻底删除铺路。 |

- **阶段 1 验收门槛**：
  - 全套标准检查通过（见第 5 节）；
  - 实测旧凭据（如 `kct` 翻译密钥）无感迁移，两个插件声明同名凭据互不串读；
  - 智谱周额度实测解析为 `1w`，Monitor 月度套餐正常切换「本月」；
  - 用已发布的 `v0.2.14` 核心二进制实测在线升级到阶段 1 候选版本，通过 `supervisor.go` 模块健康检查；
  - Monitor 热更新与卸载/恢复验收通过；
  - **阶段性独立审查**：交由 **GPT（`magpie/group/gpt-6-2-sol`）** 对阶段 1 完整 diff 与验证证据执行独立审查，清零阻断项后收口。

---

### 阶段 2：底座升级（生命周期 + UI 热更 + KAP 补齐 + 插件基础设施）

**目标**：一次性补齐“取消预装内嵌、官方改版快速热更适配、开发高价值新插件”所需的全部底层能力。

| 任务 | 负责代理 | 关键改动与涉及文件 |
| --- | --- | --- |
| **2.1 插件完整生命周期与失败自动回滚** | GLM | ① 扩展 `internal/plugins/update.go:616,805`，支持从签名目录对**未安装**官方插件执行首次在线安装；<br>② 补齐存量预装插件授权与 `signedOfficialDigest` 迁移；<br>③ 修复 `internal/plugins/update.go:923-946`，保留 `.previous` 回滚槽至 `m.enable` 成功确认后再清理，新版本启用失败自动还原旧版本并记录原因。 |
| **2.2 签名 UI 资源包独立热更新** | GLM + 4N | ① 抽出统一资产解析器，替换 macOS（`internal/desktop/inject.go:597`）、Windows 主进程桥（`internal/desktop/windows_main.go:170`）与 Windows CDP（`internal/desktop/windows_cdp.go:282`）对 `renderer.js`、`provider_enhance.js`、`host/enhancement.{js,css}` 的直接内嵌读取；<br>② 复用 `plugins-latest` Ed25519 验签通道拉取独立 `host-ui` 资源包，校验 `minCoreVersion`，异常自动回退二进制内嵌版；<br>③ 将 `injectBundleHash()`（`inject.go:644`、`windows_attach_state.go:178`）改为动态计算当前生效包摘要，利用 `bootstrap.js:10-20` 幂等替换机制自动热重载。 |
| **2.3 KAP 协议封装补齐与无痕续跑** | DeepSeek（抓包补证）→ GLM | ① DeepSeek 补证桌面运行态 `turn.updated` 与 `notice` 真实帧样本（如需要）；<br>② 扩展 `internal/desktop/kap.go`、`kap_events.go`、`service.go`：补全 `NativeItem.started_at/ended_at`、`NativeTurn.usage/steps`、`turn.error.code`、`activity` 原值、`metadata.parent_session_id`、`agent_config`；消费 `task` / `task.list` / `task.output`、`agent`、`context`、`todo`、`turn.updated`、`turns.failed`、`notice` 帧；<br>③ 修正 `sessions.watch` 订阅支持 `agent_ids`，打通 `activity.go` 中不可达的 `subagent.*` 分支；<br>④ 新增核心动作：`mcp.servers`、`mcp.test`、`tools.list`、`sessions.prompts`、`sessions.wait`、`sessions.continue` 及 `recovery.*` 权限映射；扩展 `internal/plugins/capability.go:356` 事件白名单（开放 `recovery`、`accounts` 与结构化审批/任务事件）；<br>⑤ 升级 `internal/desktop/recovery.go:499`：429 额度恢复后优先调用原生 `POST /sessions/{id}:continue` 实现无痕续跑，不支持时降级发续跑消息。 |
| **2.4 插件 UI 组件套件、声明式贡献点与开发体验** | 4N + GLM | ① 在 `web/src/plugin-runtime/` 扩展 `ui.theme()` 完整设计变量（替换 `runtime.ts:1091` 仅 7 个变量的现状），提供与官方一致的共享基础组件套件（按钮、输入框、列表、抽屉、弹窗、空状态、加载状态）；<br>② 扩展 `plugin.json` 支持声明式贡献点（静态命令、入口、JSON Schema 设置表单）与按需懒激活；<br>③ 新增 `ui:floating`（统一层级与停用自动回收）、`ui:settings-slot`（挂载官方设置分区 + 契约失配自动回落）、`ui:composer-toolbar` 插槽；<br>④ 在运行时加入每插件错误计数与自动熔断，并提供本地插件 Dev Watch 目录监听免重装热重载与 SDK 类型声明包。 |

- **阶段 2 验收门槛**：
  - 使用已发布旧二进制实测核心升级 + 外部签名 `host-ui` 热加载 + 篡改签名自动回退内嵌版；
  - 模拟坏插件热更新失败，验证自动回滚至原版本并保持可用；
  - 新 KAP 动作与 `task*`/`subagent` 事件流集成测试通过；
  - 共享组件套件与声明式设置页在明暗双主题与桌面尺寸下实机验收；
  - **阶段性独立审查**：交由 **GPT（`magpie/group/gpt-6-2-sol`）** 对阶段 2 完整 diff 与验证证据执行独立审查。

---

### 阶段 3：内置功能全面插件化与核心瘦身（建议开启 Tower 模式）

**目标**：拆解历史巨石注入脚本，按风险由低到高将 4 项内置功能迁出为独立可卸载官方插件，精简核心二进制分发并收尾旧工作台模块。

| 任务 | 负责代理 | 关键改动与涉及文件 |
| --- | --- | --- |
| **3.1 拆解 3,711 行巨石脚本 `renderer.js`** | 4N + GLM | 将 `internal/desktop/assets/renderer.js` 拆为 `bridge-client`（通信与令牌刷新）、`slot-engine`（官方界面插槽注册与契约回落）、`plugin-host`（插件加载、故障熔断与卸载清理）三层，统一纳入 `web/` TypeScript 构建并走 `host-ui` 打包。 |
| **3.2 迁出 `kimicode-plus.agent-config`（首发试点）** | GLM + 4N | 迁出 `web/src/components/NativeSettings.tsx`（子代理模型池、时限、权限规则）至基于 `ui:settings-slot` 与共享组件套件的独立插件；同时在 Go 侧为子代理模型池提供带版本校验的原子写入原语，避免开放任意 `config.save`。 |
| **3.3 迁出 `kimicode-plus.accounts`** | GLM + 4N | 迁出 `web/src/components/AccountsSection.tsx` 及切号菜单/弹窗；跨会话忙碌检查、OAuth 刷新锁、暂停定时/保活、原子写凭据与回滚留在 Go 受控原语，卸载 UI 不破坏全局切号事件总线。 |
| **3.4 迁出 `kimicode-plus.cache-guard`** | GLM + 4N | 迁出 `web/src/components/CacheSettings.tsx` 与 `SessionKeepAliveMenu.tsx`，聚焦空闲缓存保活与自动续跑管理（去掉与原生 `/compact` 重叠的基础压缩入口）；后台保活/续跑调度由持久化策略驱动。 |
| **3.5 迁出 `kimicode-plus.model-config`（最后迁出）** | GLM + 4N | 拆解 2,264 行 `internal/desktop/assets/provider_enhance.js`，将受信任表单桥与供应商模型能力/输出上限编辑 UI 剥离为按细分字段授权的独立插件，彻底统一表单视觉样式。 |
| **3.6 核心二进制瘦身与旧模块收尾** | GLM | ① 核心不再全量 `go:embed` 大体积插件，改为轻量官方引导目录，用户按需从 `plugins-latest` 首次在线安装；<br>② 跨版本过渡完成后清理已占位的 `bridge`，以及旧独立工作台 `usage`、`registry` 冗余路由和 `web/dist`；将 `internal/future` 中仍在用的 `BrowserStore`/`Workspace` 迁入核心底座后再删旧包。 |

- **阶段 3 验收门槛**：
  - 零插件状态下官方 Kimi Code 会话、设置与原生插件页完全正常，无多余后台扫描与 UI 残留；
  - 4 个迁出插件逐一测试「安装 → 启用 → 停用 → 彻底卸载（含数据清理）→ 目录重装」，无孤儿挂载、无孤儿任务；
  - 使用老版本已发布核心与真实存量数据库实测平滑升级；
  - **阶段性独立审查**：交由 **GPT（`magpie/group/gpt-6-2-sol`）** 对阶段 3 完整 diff 与验证证据执行独立审查。

---

### 阶段 4：面板沙箱隔离与差异化新插件矩阵交付（建议开启 Tower 模式）

**目标**：为第三方面板插件补齐 `sandbox iframe` 隔离，并按优先级分三批交付经查重确认完全无重叠的高价值插件（全部通过 `plugins-latest` 独立发版）。

#### 4.0 底座收尾（GLM + 4N）
- 面板类插件支持可选 `sandbox iframe` 执行模式（右侧面板、主区整页、设置页通过 `postMessage` 桥调用 `ctx`），保证第三方故障不污染官方页面 DOM 与全局变量。
- 在有真实消费者（如桌面宠物图集或自定义提示音）时，按需补齐每插件配额隔离的流式/文件 Blob 存储（突破 `internal/plugins/actions.go:19` 的 `32 KiB` 上限）及 `netproxy` 二进制/受控下载能力。

#### 4.1 新插件分批交付矩阵

| 批次 | 插件 ID 与名称 | 负责代理 | 核心定位与能力依托 |
| --- | --- | --- | --- |
| **第 1 批（高频提效核心）** | `kimicode-plus.cockpit`<br>Agent 驾驶舱 + 置顶迷你监视条（Mini HUD） | 4N + GLM | 聚焦跨会话「待审批 / 卡住异常 / 运行中」一屏总览、免切会话直接审批，以及复用 `BrowserWindow` 的 `alwaysOnTop` 屏幕角落极简监视条（不重做普通会话列表）。 |
| **第 1 批** | `kimicode-plus.guard`<br>会话护栏与失控熔断看门狗 | GLM + 4N | 面向日常普通会话：同类工具连续失败自动熔断提醒、基于 `task.list`/`started_at`/`turn.updated` 的后台任务卡死告警与一键 `task.stop`、缓存失效率异常预警。 |
| **第 1 批** | `accounts` × `recovery` 联动<br>多账号撞限智能接力 | GLM + 4N | 结合多账号余量查询、原子切号与无痕 `:continue`，当前账号撞 429 且有其他余量账号时弹出确认卡一键切号续跑（默认不静默串号）。 |
| **第 2 批（研发闭环增强）** | `kimicode-plus.relay`<br>条件式多步工作流接力 | GLM + 4N | 依托 `sessions:wait`、`turn.ended`、`sessions.prompts` 与 `handoff.commit`，将 2–4 个跨模型阶段编排为带门禁条件（无错自动续跑或人工放行）的接力链。 |
| **第 2 批** | `kimicode-plus.ledger`<br>验收账本 | GLM + 4N | 从会话记录聚合真实执行过的构建/测试命令及退出码，区分「真实命令结果 vs 模型自述」，支持一键导出 Markdown 验收块。 |
| **第 2 批** | `kimicode-plus.notifier`<br>Webhook 推送与自定义提示音 | GLM + 4N | 聚焦原生缺失的外推能力：飞书/钉钉/Telegram/Bark Webhook 推送、分事件过滤规则与自定义音频（不重复包装系统基础通知）。 |
| **第 2 批** | `kimicode-plus.diagnostics`<br>MCP 诊断与工具失败归因 | GLM + 4N | 依托 `mcp.servers`/`mcp.test`/`tools.list` 与 `turn.error.code`，展示 MCP 状态/重试/一键测试，并将多轮工具重试折叠归并到首个真实失败根因（不做底层帧抓包）。 |
| **第 3 批（按需个性化）** | `kimicode-plus.pet`<br>独立桌面宠物 | 4N + GLM | 基于 `ui:floating` 与图集存储，兼容 Codex 9/11 行图集，支持本地导入 `.zip`/`.webp`/`.png`，可选联动驾驶舱状态指示（点击直达待审批会话）。 |
| **第 3 批** | `kimicode-plus.pass`<br>会话级临时限时通行证 | GLM + 4N | 仅对当前会话签发带倒计时的安全命令放行规则（如 30 分钟内放行当前目录测试/只读命令），到期自动作废、不写全局配置。 |
| **第 3 批** | `kimicode-plus.profiles`<br>工作区配置预设 | GLM + 4N | 按项目目录绑定默认模型、子代理池与权限预设，切换项目或新建会话时提示一键套用。 |
| **第 3 批** | `kimicode-plus.tweaks` / `snippets` / `worktree` | 4N + GLM | 零权限外观微调（宽屏、隐藏 Logo、主题色，承接 Monitor 侧栏整理）；会话摘录（日常提示词库、消息书签、脱敏 Markdown/分享卡导出）；只读 Worktree 管家与跨会话改同文件冲突预警。 |

- **阶段 4 验收门槛**：
  - 第三方 `sandbox iframe` 面板注入异常不拖垮官方界面；
  - 每批新插件均通过隔离实机体验验证、独立通过 `plugins-latest` 签名验签与热更新验收；
  - **阶段性独立审查**：每批（第 1、2、3 批）收口时分别交由 **GPT（`magpie/group/gpt-6-2-sol`）** 执行一次独立审查。

---

## 5. 发布轨道与标准验证基线

### 三条独立发布轨道
1. **核心发版（`v<X.Y.Z>`）**：Go 微核、`bootstrap.js` 主进程桥、KAP 封装、SQLite 迁移等底层变动；沿用 `.github/workflows/release.yml` 签名并同步 GitHub + CNB。
2. **UI 资源包热更新（`host-ui`）**：阶段 2 上线后，Kimi Code 界面结构改版引发的 DOM 探针与宿主组件适配走签名 UI 包热更，无需发核心大版。
3. **官方插件独立热更新（`plugins-latest`）**：所有官方插件独立递增版本、经 `cmd/plugin-release` Ed25519 签名验证后同步 CNB 与 GitHub。

### 每次发版前标准验证命令
```sh
(cd web && npm run typecheck && npm test && npm run build && npm run build:host)
sh scripts/build.sh
go vet ./cmd/... ./internal/... ./plugins/...
go test ./cmd/... ./internal/... ./plugins/... -count=1
python3 scripts/test_package.py
python3 scripts/test_sync_cnb_release.py
python3 scripts/acceptance.py --binary ./dist/enhanced-kimi
```

- 阶段 1–4 每当涉及核心升级路径或旧模块退役，必须补充**已发布旧核心二进制 → 候选新版**的真实自更新演练。

# 项目配置方案维护交接

`kimicode-plus.profiles` 1.1.0 是按需签名安装的官方插件，支持独立热更新。最低核心版本为 `0.2.36`，使用 API v2 的 inline 模式。`profiles-panel` 贡献点打开右侧面板，目录命中提示通过 `ui:floating` 挂载。

## 源码和契约

`poolVersion: 2` 保留候选顺序、每项用途与档位、供应商顺序、跟随主模型及规则。省略某项档位表示保持，空字符串表示清除。采集和撤销按快照精确还原，旧方案缺省的全局字段保持现值。显式候选空数组只清候选，`clearPool: true` 才清整池。旧默认项只保留兼容读取。

| 源码 | 职责 |
| --- | --- |
| [`model/`](../profiles-src/src/model) | POSIX、盘符和 UNC 路径匹配，配置差异及写入载荷。模型 ID、规则解析和超时精度与 Agent Config 共用。 |
| [`services/config.js`](../profiles-src/src/services/config.js) | 读取核心配置快照及会话信息，发送轻量配置变更通知。 |
| [`services/storage.js`](../profiles-src/src/services/storage.js) | 串行化存储写入。先写入并核对独立方案记录，再提交索引，核对索引后清理旧键 `profiles.items`。按 UTF-8 JSON 长度实施 28 KiB 单值预算。 |
| [`state/`](../profiles-src/src/state) | 方案编辑草稿转换，以及按域检查、写入、读回和报告冲突。 |
| [`ui/`](../profiles-src/src/ui) 和 [`styles/`](../profiles-src/src/styles) | 右侧列表与编辑、预览、独立通知及宿主浮层。 |
| [`entry/renderer.js`](../profiles-src/src/entry/renderer.js) | 安装生命周期、快捷命令、活动会话及套用事务协调。 |

套用固定预览版本，以 `expectedDefaultModel` 或 `revision` 提交 `config.save`、`agents.pool.set` 和 `agents.rules.set`。一个域遇到冲突会停止后续写入，界面仍展示已经读回确认的结果。撤销同样核对套用后记录的版本。超时用 `timeoutMs` 比较、读回和写入，支持小数秒以及明确清除。

本目录和 `profiles-src/` 归本插件维护。目录登记及当前与历史内容摘要按[插件改版同步](../AGENTS.md#插件改版的五项同步)交接给核心所有者。`AGENTS.md` 和 `RELEASE_NOTES.md` 由打包器排除。

## 构建和验证

从仓库根目录执行。构建使用 `web/` 的 esbuild 依赖。

```sh
node plugins/profiles-src/build/bundle.mjs
node plugins/profiles-src/build/bundle.mjs --check
(cd web && npm run test:build && node --test .test-build/web/tests/plugin-agent-profiles-v2.test.js .test-build/web/tests/plugin-w1d-fixes.test.js)
go test ./internal/desktop -run 'Test(ConfigSaveExpectedDefaultModelConflict|AgentPoolSetClearTimeoutAndMaxSteps|AgentPoolClearMaxStepsAliasAndTimeoutMsPrecision)$' -count=1
```

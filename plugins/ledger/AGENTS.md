# 实测核对交接

`kimicode-plus.ledger` · `1.0.6` · `apiVersion: 2` · `sandbox` · `minCoreVersion: 0.2.15`

这是官方按需签名安装的插件。运行时包包含 `plugin.json`、`LICENSE` 和 `frame.js`。源码在 [ledger-src](../ledger-src/)，包内 `frame.js` 由 esbuild 生成。宿主按清单加载单文件 ESM，SHA-256 内容摘要包含运行时文件。`AGENTS.md` 和 `RELEASE_NOTES.md` 排除在归档及内容摘要之外。

## 构建与验证

从仓库根目录执行。构建复用 `web/` 已安装的 esbuild。

```sh
node plugins/ledger-src/build/bundle.mjs
node plugins/ledger-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test .test-build/web/tests/plugin-ledger-v2.test.js)
(cd web && node --test --test-name-pattern='^ledger ' .test-build/web/tests/plugin-pet-relay-cockpit.test.js)
```

`--check` 逐字节核对产物，同一构建检查大小与运行时 import。专属用例从生成产物进入，覆盖回执、声明、导出、存储及沙箱挂载。根级目录版本和 `CurrentOfficialDigests` 由核心所有者接手，发版前按[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)核对。

## 源码地图

| 目录 | 职责 |
| --- | --- |
| [`model/`](../ledger-src/src/model/) | `shell-parser.js` 分词、语法片段和退出码归属。`command-classify.js` 提取命令类型、Make 目标与执行范围。`verdict.js` 解析回执。`claims.js` 索引和核对声明。`export-format.js` 计算选中统计并生成 Markdown、POSIX Shell 或 Windows 纯文本复核。 |
| [`services/`](../ledger-src/src/services/) | `history.js` 读取会话视图和历史，归并为命令记录。`snapshots.js` 管理预算裁剪和索引。`export.js` 适配宿主的复制和导出。 |
| [`state/`](../ledger-src/src/state/) | `store.js` 保存每个挂载实例的状态。`merge.js` 复用解析及声明结果。`selection.js` 保留分页和刷新的勾选。 |
| [`ui/`](../ledger-src/src/ui/) | `onboarding.js` 管理会话头部和徽章示例。`evidence-view.js` 管理命令、声明与列表。`export-view.js` 管理可编辑预览和快照。`dom.js` 提供 UIKit 类名和图标。 |
| [`styles/ledger.css`](../ledger-src/src/styles/ledger.css) 与 [`entry/frame.js`](../ledger-src/src/entry/frame.js) | iframe 内样式、挂载、订阅和释放。 |

## 宿主与数据契约

- `ledger-panel` 贡献到 `right-panel`，`kimicode-plus.ledger.open` 由宿主注册。清单能力沿用 `ui:entry`、`ui:right-panel`、`ui:main-area`、`sessions:read`、`sessions:history`、`storage`、`commands`，兼容右栏及独立窗口。
- 历史通过 `sessions.list`、`sessions.view`、`sessions.history` 读取，挂载订阅 `session:<sessionId>`。打开源会话经 `ctx.sessions.open`。脚本仅由用户通过宿主复制或导出。
- 结构化 `exit 0` 只有在能归属相关验证步骤且覆盖对应范围时支持声明。后台、吞码链和无法判断的语法会在界面标明原因。声明按命令 `seq` 查询，分页复用命令解析和未受影响的声明结果。
- 快照详情和索引沿用 v1 键。详情先写，索引随后提交，有条件写入时按宿主支持的 CAS 合并。两种值各自按最终 JSON 的 UTF-8 字节计量，控制在 28 KiB 以下。旧详情按实际数组重新显示留存数量。

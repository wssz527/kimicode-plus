# 多账号切换交接

`kimicode-plus.accounts` 1.1.7 是官方按需安装的签名插件。使用第二版插件接口和默认内联执行模式。接力候选与切号确认沿用 1.1.3 引入的核心契约，最低核心版本为 0.2.25。主入口和独立设置共用 `renderer.js`，运行时包还包含 `plugin.json` 与 `LICENSE`。

## 修改和验证

从仓库根目录运行。构建需要先安装 `web/` 的现有依赖。编辑 `../accounts-src/` 后生成单文件，使用 `--check` 检查发布目录是否与源码逐字节一致。

```sh
node plugins/accounts-src/build/bundle.mjs
node plugins/accounts-src/build/bundle.mjs --check
(cd web && npm run typecheck && npm run test:build && node --test \
  .test-build/web/tests/plugin-accounts-v2.test.js \
  .test-build/web/tests/accounts.test.js \
  .test-build/web/tests/plugin-stage2.test.js \
  .test-build/web/tests/plugin-w1d-fixes.test.js \
  .test-build/web/tests/ux-polish.test.js)
```

发布前交接根级目录版本和包摘要给核心所有者，由其保留历史摘要并执行 [官方插件五项同步](../AGENTS.md#插件改版的五项同步)。`AGENTS.md` 和 `RELEASE_NOTES.md` 由 `internal/pluginpackage.IsRuntimeFile` 排除。添加、改名、取消删除或真实切号的桌面验证使用隔离 `--data-dir`、`--host-profile` 和 `--kimi-home`。

## 源树地图

| 源文件 | 职责 |
| --- | --- |
| `entry/renderer.js` | 保留 `activate`、`renderSettings`、额度工具及入口常量，装配命令和宿主槽位 |
| `model/quota.js`、`model/recovery.js`、`model/handled.js` | 额度展示和候选排序、撞限会话与回合标识、已处理记录的容量和失效规则 |
| `services/accounts.js` | 核心读取与取消、切号预检目标校验、头像地址过滤、宿主事件与浮层适配 |
| `state/shared.js` | 按核心桥引用计数，统一账号读取、登录轮询、额度刷新和跨入口操作锁 |
| `state/quick-switch.js` | 列表、切换目标、确认操作和返回的请求代次及浮层生命周期 |
| `state/relay.js`、`state/preferences.js` | 自动与手动检查队列、续跑快照及账号复核、收起后恢复和偏好首读及写入 |
| `ui/manager.js`、`ui/account-menu.js` | 官方账户槽和独立设置共享的管理页、原地更新的账号行、删除确认和原生菜单 |
| `ui/relay-card.js`、`ui/relay-settings.js`、`ui/common.js` | 接力交互及设置、共享额度与预检视图、主题和局部样式生命周期 |
| `styles/accounts.css`、`build/bundle.mjs` | 具名样式和自包含的单文件构建 |

## 宿主与核心契约

- 官方账户槽和插件设置按 `ctx.core` 共享读取、操作锁与刷新请求。仅在有可见订阅者时自动刷新额度，失败后同一批账号冷却 60 秒。最后一个入口释放时终止未完成的读取并清理监听。
- 上次读数与当前可用额度分开显示。缺少时间、时间在未来、已过重置点或读数冲突时不能按本地估算批准接力。用户主动检查优先于合并的自动事件。
- 切号前核对来源、目标、绑定版本和原会话回合。版本冲突要重新确认。已随切号提交 `continueTurnId` 时，不因回执缺失或冲突自动补发。`alreadyAdvanced` 只说明会话已推进或已离开等待。
- 账号管理调用 `accounts.list`、`accounts.refreshQuotas`、`accounts.saveCurrent`、`accounts.beginAdd`、`accounts.completeAdd`、`accounts.cancelPending`、`accounts.rename`、`accounts.delete`、`accounts.switchPreflight` 与 `accounts.switch`。核心负责凭据、实际切号和忙碌检查。普通预检由核心查询活跃模型，接力用原会话公开模型字段作为提示。
- 额度行、摘要、接力候选与等待提示共用 `model/quota.js`。同时识别 `windows` 的标准键、旧 OAuth 裸键和旧版顶层字段。单独的月总量显示为「月额度」，有 Code 子额度时分别显示「月总」「月Code」，两者不相加。同一窗口有多份读数时保留更低余量，并检查各份读数的有效性。
- 旧数据缺少周窗或带有 `not_applicable` 占位时，省略周项，不影响接力与重置时间。只有已知余量的周窗才展示。核心明确标记 `unknown`、声明有周窗却缺读数、或窗口与适用性冲突时，暂停本地推荐和等待时间推算。钱包已开启或读数未知时保留提示和原授权检查。
- 核心返回的 `relay.candidates` 包含空列表时也以其裁决为准。切换前、排队切换后单独续跑前须复核最新名单。旧核心未提供名单时才按 `relayRequestWork` 默认值估算，当前账号需 1%，切入其他账号另需 0.5%。核心明确返回 `waitTarget.known=false` 时保留未知状态。
- 接力监听 `accounts`、`recovery` 和宿主 `ekd:active-session` 事件，调用 `recovery.get`、`sessions.list` 和 `sessions.continue`。提交续跑必须带预期账号及已知会话回合信息。偏好沿用 `relayPrefs`，两个开关在第一次读取后合并写入。
- 注册 `kimicode-plus.accounts.openSwitch` 和 `kimicode-plus.accounts.checkRelay`。官方账户使用 `account` 设置槽，原生菜单使用 `account-menu` 槽。菜单沿用宿主类名，旧宿主关闭菜单走兼容的 `Escape` 事件。
- 头像支持 Kimi 与月之暗面受信域名的 HTTPS 地址及受大小限制的内嵌光栅图。其他头像显示账号首字。

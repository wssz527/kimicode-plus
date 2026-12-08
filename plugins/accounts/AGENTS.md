# 多账号切换交接

`kimicode-plus.accounts` 1.1.2 是官方按需安装的签名插件。使用第二版插件接口和默认内联执行模式，最低核心版本为 0.2.15。主入口和独立设置共用 `renderer.js`，运行时包还包含 `plugin.json` 与 `LICENSE`。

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

- 账号管理调用 `accounts.list`、`accounts.refreshQuotas`、`accounts.saveCurrent`、`accounts.beginAdd`、`accounts.completeAdd`、`accounts.cancelPending`、`accounts.rename`、`accounts.delete`、`accounts.switchPreflight` 与 `accounts.switch`。核心负责凭据、实际切号和忙碌检查。普通预检由核心查询活跃模型，接力用原会话公开模型字段作为提示。
- 接力监听 `accounts`、`recovery` 和宿主 `ekd:active-session` 事件，调用 `recovery.get`、`sessions.list` 和 `sessions.continue`。提交续跑必须带预期账号及已知会话回合信息。偏好沿用 `relayPrefs`，两个开关在第一次读取后合并写入。
- 注册 `kimicode-plus.accounts.openSwitch` 和 `kimicode-plus.accounts.checkRelay`。官方账户使用 `account` 设置槽，原生菜单使用 `account-menu` 槽。菜单沿用宿主类名，旧宿主关闭菜单走兼容的 `Escape` 事件。
- 头像支持 Kimi 与月之暗面受信域名的 HTTPS 地址及受大小限制的内嵌光栅图。其他头像显示账号首字。

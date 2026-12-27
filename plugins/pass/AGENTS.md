# 临时免确认维护交接

`kimicode-plus.pass` 1.0.7 是按需安装的官方 inline 插件，通过签名通道独立热更。`apiVersion` 为 2，`minCoreVersion` 为 `0.2.15`，适用宿主 `1.*`。

## 源码与发行

维护 [pass-src](../pass-src/AGENTS.md)。运行时包由 `plugin.json`、生成的 `renderer.js` 和 `LICENSE` 组成。版本和内容摘要按[插件五项同步](../AGENTS.md#插件改版的五项同步)交接给目录维护者。

```sh
node plugins/pass-src/build/bundle.mjs
node plugins/pass-src/build/bundle.mjs --check
```

## 权限和恢复契约

- 清单能力保持 `ui:entry`、`ui:right-panel`、`ui:composer-toolbar`、`sessions:read`、`sessions:approve`、`storage`、`commands`。右栏入口为 `pass-panel`。现有命令为 `kimicode-plus.pass.open` 和 `kimicode-plus.pass.revoke`。
- `sessions.view` 提供结构化审批参数，`sessions.approve` 携带 `passGuard`。核心回读 `pass.guardState:<encodeURIComponent(sessionId)>`，验证有效期、撤销和真实文件系统边界。插件签发、更新和撤销该键均用 CAS。缺少 CAS 时，聊天中的人工审批继续可用。[核心守卫](../../internal/plugins/v2.go#L2824)
- CAS 失败时在插件共享存储写入 `pass.revoked:<passId>`，供恢复、轮询和提交前对账。同源旧版墓碑用于迁移和本窗口立即停止。面板在守卫 CAS 补写成功后确认撤销。跨版本窗口对该补写的依赖由现有核心守卫契约决定。[共享撤销适配](../pass-src/src/services/revocations.js)
- 项目脚本、测试和构建在聊天中逐次确认。Git 自动放行使用逐子命令审批表。审计和表单偏好分别使用 `pass.auditLog` 和 `pass.formPrefs`。

独立验证入口为 `web/tests/plugin-pass-v2.test.ts` 和 `web/tests/plugin-pass.test.ts`。并行改版用 `work/` 下独立 TypeScript 输出目录。旧用例的 Go 测试免确认及 CAS 冲突后强写断言应由共享测试维护者与新版策略对齐。

只显示可实际自动放行的规则，测试和构建仍在对话中逐次确认。

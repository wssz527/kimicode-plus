# 消息推送与提示音源树维护

- `src/entry/renderer.js` 导出 `activate`、`renderSettings` 与既有工具函数。激活控制器负责后台订阅，独立设置控制器只服务当前面板。
- `src/model/` 负责事件标识、配置归一化与免打扰规则。`src/services/` 处理凭据状态、音频和投递适配。`src/state/` 管理订阅、渠道与审计。界面和作用域样式分别在 `src/ui/` 和 `src/styles/`。
- 使用已有的 `web/` 构建依赖。从仓库根目录运行 `node plugins/notifier-src/build/bundle.mjs`，再加 `--check` 逐字节核对发布入口。
- Vault 状态回读只同步凭据元数据及对应节点。渠道配置与审计分别控制序列化后的 UTF-8 字节数并串行写入。卸载清空凭据草稿、音频引用及可见期定时器。
- 入口契约和隔离回归测试见 [插件维护交接](../notifier/AGENTS.md)。

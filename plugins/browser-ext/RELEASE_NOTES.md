## 1.0.2

- 切回 KimiCode+ 时会一并启用自动分流。旧窗口的普通开启操作不会主动接替 KimiWork +。新增占用、读取与还原失败提示。

## 1.0.1

- 修复关闭浏览器扩展桥接时，系统分流还原被取消或失败仍显示成功的问题：保留真实警告，并在状态卡和「高级与手动分流」中持续提供「还原系统分流」入口，便于恢复用户原有系统代理设置。

## 1.0.0

- 新增浏览器扩展桥接：把 Kimi Code 已配置的全部供应商与模型（OpenAI / Kimi Code / Anthropic / OpenAI Responses / Gemini）注入 Chrome / Edge 官方 Kimi 浏览器扩展侧边栏（`kcp/` 前缀），无需重复录入 API Key。
- 支持常驻后台与离线只读回退：关闭 Kimi Code Desktop 窗口后依然保持扩展代理在线；`kcp/managed:kimi-code/*` 自动跟随多账号切换，绝不篡改官方刷新令牌。
- 与 `KimiWork +` 按方案 A 共享租约零冲突共存：独立端口 `28767`、`/kcp-extbridge.pac` 与仅限 `agent-gw.kimi.com` 的本机受限 CA；支持一键和平交接、保留原始系统代理、串联现有手动代理，停用或卸载插件自动清理。

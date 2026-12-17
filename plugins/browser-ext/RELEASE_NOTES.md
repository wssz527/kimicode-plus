## 1.0.0

- 新增浏览器扩展桥接：把 Kimi Code 已配置的全部供应商与模型（OpenAI / Kimi Code / Anthropic / OpenAI Responses / Gemini）注入 Chrome / Edge 官方 Kimi 浏览器扩展侧边栏（`kcp/` 前缀），无需重复录入 API Key。
- 支持常驻后台与离线只读回退：关闭 Kimi Code Desktop 窗口后依然保持扩展代理在线；`kcp/managed:kimi-code/*` 自动跟随多账号切换，绝不篡改官方刷新令牌。
- 与 `KimiWork +` 按方案 A 共享租约零冲突共存：独立端口 `28767`、`/kcp-extbridge.pac` 与仅限 `agent-gw.kimi.com` 的本机受限 CA；支持一键和平交接、保留原始系统代理、串联现有手动代理，停用或卸载插件自动清理。

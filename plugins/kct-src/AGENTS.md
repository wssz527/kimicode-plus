# 思考翻译源树维护

- `src/entry/renderer.js` 装配翻译引擎、思考段落、快捷设置与卸载。`src/entry/settings.js` 单独提供完整设置页。
- `src/model/` 处理 Markdown、链接、目标语言和流式稳定前缀。`src/services/` 负责服务请求、批处理与缓存分片。`src/state/` 管理设置签名和思考段落调度。视图和样式分别在 `src/ui/` 与 `src/styles/`。
- 使用已有的 `web/` 构建依赖。从根目录运行 `node plugins/kct-src/build/bundle.mjs` 生成两个发布入口，再加 `--check` 逐字节核对。两个入口都由宿主独立加载。
- 缓存读兼容旧数组索引。写入时先提交分片、再提交索引，最后回收旧分片。手动清除通过窗口事件串联两个入口，由活动引擎写入空索引并使当前段落译文和重试状态失效。
- 入口契约和隔离回归测试见 [插件维护交接](../kct/AGENTS.md)。

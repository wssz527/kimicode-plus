# 外观微调构建源树

`kimicode-plus.tweaks` 1.0.3 使用 `apiVersion: 2` 和默认 `inline` 模式，是按需签名安装的官方扩展，支持独立签名热更新。发布包见 [外观微调](../tweaks/AGENTS.md)。本目录与发布包由 Tweaks 所有者维护，目录元数据与内容摘要交由核心所有者同步。详见[插件改版的五项同步](../AGENTS.md#插件改版的五项同步)。

## 模块布局

| 位置 | 职责 |
| --- | --- |
| `src/model/contrast.js` | Hex 校验与输入诊断、sRGB 相对亮度、WCAG 2.1 对比度计算、前景选色与明度自动保底 |
| `src/model/palette.js` | 五套预设与自定义强调色在浅/深主题下的 WCAG AA 达标色板生成 |
| `src/model/css-plan.js` | 配置归一化、非法色值回退、`density`/`compactDensity` 优先级裁决、四类内容字号与受控名空间 CSS 生成 |
| `src/services/settings-store.js` | `storage` 事件键名过滤与插件存储读取 |
| `src/services/host-style.js` | `style[data-ekdp-tweaks="1"]` 节点重建校验、宿主表面命中探测、侧栏安全检查及与 Monitor 的共享所有权管理 |
| `src/state/activation.js` | 激活生命周期、微任务合并存储重载、窄范围侧栏 `MutationObserver`、`document.hidden` 延期补检与卸载零残留 |
| `src/ui/settings-preview.js` | 三秒上手并排对比预览、预览/已保存态区分、非法色值内联提示与重置、Monitor 冲突提示、表单缺失安全降级 |
| `src/styles/{density,typography,sidebar,preview}.css` | 间距、标题/表格字号、侧栏避让及预览卡作用域样式 |
| `src/entry/renderer.js` | 打包入口，导出 `activate`、`renderSettings` 及纯规则/探测辅助函数 |
| `build/bundle.mjs` | 复用 `web/node_modules/esbuild` 原子输出自包含 `plugins/tweaks/renderer.js` 并支持 `--check` 逐字节校验 |

## 运行契约与不变量

- 声明能力保持 `["ui:settings", "storage"]`，无核心业务动作与跨插件命令，`minCoreVersion: "0.2.15"`。
- 宿主样式挂载在 `document.head` 的 `style[data-ekdp-tweaks="1"]`，全默认配置下 `textContent === ""`，停用后移除样式节点、清理 `ekdp-tweaks-sidebar-tidy` 类并仅从 `data-ekdp-sidebar-tidy-owners` 移除 `"tweaks"`（不破坏 Monitor 的 `ksb-sidebar-tidy`）。
- 间距优先级：显式 `density: "airy" | "compact"` 优先于旧布尔开关 `compactDensity`；仅当 `density === "default"` 且 `compactDensity === true` 时应用兼容紧凑规则，不产生互相覆盖的 `gap`/`padding`/`line-height`。
- `storage` 事件若 `event.key == null`（含 `new Event("storage")` 与 `storage.clear()`）触发微任务合并重载；非本插件键名直接忽略。
- 预览卡自身样式通过 `<style data-ekdp-tweaks-preview="1">` 作用域内嵌于 `.ekdp-tweaks-preview` 节点，不污染宿主 `document.head`。

## 构建与独立验证

从仓库根目录运行构建与一致性校验（前置已执行 `cd web && npm ci`）：

```sh
node plugins/tweaks-src/build/bundle.mjs
node plugins/tweaks-src/build/bundle.mjs --check
```

回归测试使用 `work/` 下的独立 tsconfig 继承 `web/tsconfig.test.json` 与独立 `outDir`，同时覆盖新增的 `web/tests/plugin-tweaks-v2.test.ts` 与既有 `web/tests/plugin-pet-relay-cockpit.test.ts` 的 `^tweaks ` 用例，验证完毕清理临时配置和构建输出。

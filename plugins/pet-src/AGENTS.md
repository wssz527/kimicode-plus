# 桌面宠物源码

在本目录编辑源码，使用已安装的 `web/` esbuild 依赖构建并核对自包含单文件 ESM。生成文件位于 [pet/renderer.js](../pet/renderer.js)。

```sh
node plugins/pet-src/build/bundle.mjs
node plugins/pet-src/build/bundle.mjs --check
```

| 路径 | 职责 |
| --- | --- |
| `src/model/` | 常量预算、内置无损 WebP 资产（`artwork-data.js`）、精灵图网格与缓存（`sprite-grid.js`）、审批对账（`approvals.js`）与会话分类（`session.js`） |
| `src/services/` | 导入前体积/ZIP 中央目录预算与配额预留（`blob.js`）、受限像素/并发解码与保护活动形象的 LRU 缓存（`decode.js`）、降采样缩略图队列（`thumbnails.js`） |
| `src/state/` | 拖拽生命周期统一收尾（`drag.js`）、稳定动画循环（`loop.js`）与唯一运行时状态/退避回读（`runtime.js`） |
| `src/ui/`、`src/styles/` | 零 `innerHTML` DOM 工具、悬浮气泡、悬浮小宠、右侧形象与设置面板及作用域样式 `pet.css` |
| `src/entry/renderer.js` | 宿主 `activate(ctx)` 装配与全部既有公开导出 |
| `artwork/` | 从发行目录迁出归档的 7 份历史 SVG 原稿（运行时实际使用内嵌 WebP，不随发行包打包） |

验证使用 `web/tests/plugin-pet-v2.test.ts` 与既有 `web/tests/plugin-pet-relay-cockpit.test.ts` 核对生成产物；`plugins/pet/plugin.json` 热更须保持 `minCoreVersion: "0.2.15"` 与能力集合不变。

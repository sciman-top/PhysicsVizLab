# 交付物归宿

本目录只放**可由命令重建**的产物，以及历史发行包。它是"读者找成品"的位置，因此不得出现无法复现、或与本仓物理模型不一致的文件。

## 当前内容

| 路径 | 性质 | 来源 |
|---|---|---|
| `electricity/release.json` | 发布门禁标记 | `pnpm export:media` 写入；当前 `BLOCKED` |
| `releases/rheostat-0.3.2.zip` | 历史发行包（已冻结） | ADR-014/021 的 0.3.2 离线预览包；不再追加 |
| `releases/rheostat-0.3.2.zip.sha256` | 上述 ZIP 的校验和 | 同上 |

定版媒体（`electricity/<scene>/*.mp4|gif`）由 `pnpm export:media` 生成，**受两级门禁阻断**：`release.json` 当前为 `BLOCKED`，所以目录里没有定版媒体文件。批准状态以 `pnpm storyboard:list` / `pnpm storyboard:animatic:list` 为准（2026-12-04 实测 21/21 与 3/3 approved），批准之后尚未重跑导出。这是设计结果，不是缺失——未定版的镜头不应出现在读者找成品的地方（ADR-030）。

## 为什么删掉两份单文件 HTML 课件

`变阻器-滑动变阻器教学动画-最终正式版.html` 与 `变阻器-最终交付-01.html`（各 170 KB，同一 SHA256）曾作为"推荐主交付文件"放在这里。2026-11-08 复核后移出仓库，归档在 `_external/deliverables-archive/rejected-standalone-html/`（可用 `git log` 恢复）。它们同时违反了四条已写下的约束：

1. **第二份物理实现**：文件内自带 `getSliderContactHelixU()`、`WIRE_TURNS = 34`、`CYLINDER_RADIUS = 2.4`，而本仓 `assets/models/rheostat.source.json` 声明 `turns: 26`、`ceramicRadius: 1.18`。同名函数、不同常数——任何一侧改动都不会让另一侧失败。这与"接线拓扑和物理公式只在`src/domain/rheostat.ts` 实现一次"直接冲突。
2. **绕过 GLB 资产合同**：几何由 `THREE.CatmullRomCurve3` / `TubeGeometry` 在页面里程序化生成，不加载 `assets/models/rheostat.glb`。而 `AGENTS.md` 要求"画面内的几何必须在 `rheostat.glb` 与其 `source.json` 声明的稳定节点里"。
3. **从 CDN 加载运行时**：`cdn.tailwindcss.com`、`three.js r128`、`jsdelivr` 的 OrbitControls。既有不变量写的是"核心制作链不调用 CDN"，ADR-001 与 ADR-008 也明确拒绝 CDN。
4. **不由任何命令产生**：`package.json` 里没有它的构建入口，唯一相关的 `tools/capture-deliverables-v05.mjs` 只对它截图、也未被任何脚本调用。读者无法判断这份文件对应哪版源码。

保留它等于在"成品位"放一份无法追溯、且与当前模型数值不一致的副本。历史内容仍在 Git 与归档目录里，恢复入口明确。

**2026-12-04 核对（ADR-042）**：上文描述的是 2026-11-08 移除的版本（175,146 B，SHA-256 `3cae9117…`，归档于 `_external/deliverables-archive/rejected-standalone-html/`）。本机 `deliverables/` 现存的同名文件是作者其后的离线版（815,664 B，SHA-256 `9D266797…672CD7`，与归档的 `变阻器-最终交付-13-等效文案精简.html` 字节一致）：three r128 与 OrbitControls 已内联、全文件无外链，并自带 `renderer` / `force-rendering` metas 与 WebGL 中文排查指引——第 3 条对现存版本不成立，第 1、2、4 条仍然成立。自 ADR-042 起，该文件是滑动变阻器 V3 重构的**内容与交互冻结基准**（不是交付物、不入库，被 `.gitignore` 忽略）。

## 交付规范固化（强制要求）

按用户明确要求，**后续所有类似单文件 HTML 最终交付物必须为 100% 完全脱机纯离线版**：
1. **零外部网络依赖**：严禁引用任何公网 CDN 脚本或样式（如 cdnjs, jsdelivr, tailwindcss 等），Three.js 及 OrbitControls 等核心库必须完整内联内嵌。
2. **真单文件即插即用**：保证在完全拔掉网线、封闭局域网、农村教学点多媒体黑板上 100% 毫秒级直接运行。
3. **双核浏览器极速模式优先**：必须内置 `<meta name="renderer" content="webkit">`，防止国产双核浏览器误入 IE 兼容模式。
4. **WebGL 故障自检兜底**：具备优雅的 WebGL 运行环境捕获与中文排查指引，杜绝因显卡驱动/硬件加速缺失产生无提示黑屏。

## 双形态 HTML 交付（ADR-041，2026-11-11 起）

ADR-039 的"单文件 HTML 在交付合同之外"由 ADR-041 修订：**正式交付同时提供两种 HTML**，且两者必须同源自同一份构建产物——

| 形态 | 命令 | 产物 | 用途 |
|---|---|---|---|
| 多文件 Web 版 | `pnpm build` | `dist/` | 预览、部署到可联网/局域网静态服务器的正常形态 |
| 单文件离线版 | `pnpm build:offline` | `deliverables/物理动画-离线单文件.html` | 拔网线即用：U 盘拷贝、封闭局域网、农村教学点 |

单文件版由 `tools/media/build-offline-html.mjs` 把 **dist 同源字节**（单一物理实现、真 GLB、自托管字体、Stage 全链）内联进一个 HTML，并注入双核 `webkit` metas。四条强制要求由机器核验，不靠自觉：

1. **零外网**：构建自检拒绝任何残留资产引用与 `http(s)` 属性；e2e（`tests/e2e/offline-file.spec.ts`）以 file:// 加载并 abort 一切 http(s) 请求后仍完成 GLB 渲染与场景切换。
2. **即插即用**：GLB 与 6 个字体子集以 data: URL 内联，`inlineDynamicImports` 折叠全部懒加载 chunk；e2e 实测 file:// 直开。
3. **双核极速模式**：`renderer`/`force-rendering`/`X-UA-Compatible` 注入并由 e2e 断言。
4. **WebGL 兜底**：继承正版的 `ErrorBoundary`（"场景加载失败 + 中文排查指引 + 重试"）与 HelixCanvas 的 WebGL2/GLB 失败路径——这是旧单文件要手写遮罩才能补齐的能力，同源方案天然拥有。

**旧的两份 `变阻器-*.html` 仍不在合同内**：它们是绕过 Stage 的第二物理实现（常数与资产合同不一致），留存于本机、被 .gitignore 忽略，不因本 ADR 获得交付地位。其中 `变阻器-滑动变阻器教学动画-最终正式版.html` 自 ADR-042 起作为 V3 重构的内容与交互冻结基准（非交付物）。单文件离线版的体积约 2.7 MB（生成物，不入 Git，与 MP4/GIF 同一"一条命令重建"政策）。

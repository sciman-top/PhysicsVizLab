# 交付物归宿

本目录只放**可由命令重建**的产物，以及历史发行包。它是"读者找成品"的位置，因此不得出现无法复现、或与本仓物理模型不一致的文件。

## 当前内容

| 路径 | 性质 | 来源 |
|---|---|---|
| `electricity/release.json` | 发布门禁标记 | `pnpm export:media` 写入；当前 `BLOCKED` |
| `releases/rheostat-0.3.2.zip` | 历史发行包（已冻结） | ADR-014/021 的 0.3.2 离线预览包；不再追加 |
| `releases/rheostat-0.3.2.zip.sha256` | 上述 ZIP 的校验和 | 同上 |

定版媒体（`electricity/<scene>/*.mp4|gif`）由 `pnpm export:media` 生成，**受两级门禁阻断**：当前关键帧与 Animatic 未获人工批准，所以目录里没有媒体文件。这是设计结果，不是缺失——未定版的镜头不应出现在读者找成品的地方（ADR-030）。

## 为什么删掉两份单文件 HTML 课件

`变阻器-滑动变阻器教学动画-最终正式版.html` 与 `变阻器-最终交付-01.html`（各 170 KB，同一 SHA256）曾作为"推荐主交付文件"放在这里。2026-11-08 复核后移出仓库，归档在 `_external/deliverables-archive/rejected-standalone-html/`（可用 `git log` 恢复）。它们同时违反了四条已写下的约束：

1. **第二份物理实现**：文件内自带 `getSliderContactHelixU()`、`WIRE_TURNS = 34`、`CYLINDER_RADIUS = 2.4`，而本仓 `assets/models/rheostat.source.json` 声明 `turns: 26`、`ceramicRadius: 1.18`。同名函数、不同常数——任何一侧改动都不会让另一侧失败。这与"接线拓扑和物理公式只在`src/domain/rheostat.ts` 实现一次"直接冲突。
2. **绕过 GLB 资产合同**：几何由 `THREE.CatmullRomCurve3` / `TubeGeometry` 在页面里程序化生成，不加载 `assets/models/rheostat.glb`。而 `AGENTS.md` 要求"画面内的几何必须在 `rheostat.glb` 与其 `source.json` 声明的稳定节点里"。
3. **从 CDN 加载运行时**：`cdn.tailwindcss.com`、`three.js r128`、`jsdelivr` 的 OrbitControls。既有不变量写的是"核心制作链不调用 CDN"，ADR-001 与 ADR-008 也明确拒绝 CDN。
4. **不由任何命令产生**：`package.json` 里没有它的构建入口，唯一相关的 `tools/capture-deliverables-v05.mjs` 只对它截图、也未被任何脚本调用。读者无法判断这份文件对应哪版源码。

保留它等于在"成品位"放一份无法追溯、且与当前模型数值不一致的副本。历史内容仍在 Git 与归档目录里，恢复入口明确。

## 交付规范固化（强制要求）

按用户明确要求，**后续所有类似单文件 HTML 最终交付物必须为 100% 完全脱机纯离线版**：
1. **零外部网络依赖**：严禁引用任何公网 CDN 脚本或样式（如 cdnjs, jsdelivr, tailwindcss 等），Three.js 及 OrbitControls 等核心库必须完整内联内嵌。
2. **真单文件即插即用**：保证在完全拔掉网线、封闭局域网、农村教学点多媒体黑板上 100% 毫秒级直接运行。
3. **双核浏览器极速模式优先**：必须内置 `<meta name="renderer" content="webkit">`，防止国产双核浏览器误入 IE 兼容模式。
4. **WebGL 故障自检兜底**：具备优雅的 WebGL 运行环境捕获与中文排查指引，杜绝因显卡驱动/硬件加速缺失产生无提示黑屏。

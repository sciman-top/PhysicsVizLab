# 交付物归宿

本目录只放**可由命令重建**的产物，以及历史发行包。它是"读者找成品"的位置，因此不得出现无法复现、或与本仓物理模型不一致的文件。

## 当前内容

| 路径 | 性质 | 来源 |
|---|---|---|
| `electricity/release.json` | 发布门禁标记 | `pnpm export:media` 写入；当前状态见该文件与 `storyboard/REVIEW.md`（可选视频导出轨） |
| `PhysicsVizLab合集/index.html` | gitignored 生成物：`npm run build:deliverables` / `npm run build:catalog` 一键重建（13 KiB 轻量合集总入口，按需加载下方独立动画、切走即销毁释放内存，ADR-044） | `tools/media/build-catalog-pack.mjs` |
| `PhysicsVizLab合集/电学/滑动变阻器.html` | gitignored 生成物：`npm run build:deliverables` 一键重建（与 `references/legacy/变阻器-滑动变阻器教学动画-最终正式版.html` 逐字节一致，可直接单独拷走/分享） | `tools/media/build-offline-html.mjs --scene rheostat` |
| `PhysicsVizLab合集/电学/焦耳定律.html` | gitignored 生成物：`npm run build:deliverables` 一键重建（独立 2D 完整离线版，自动不含 3D 引擎，可直接单独拷走/分享） | `tools/media/build-offline-html.mjs --scene joule` |
| `PhysicsVizLab合集/电学/直流电动机.html` | gitignored 生成物：`npm run build:deliverables` 一键重建（独立 2.5D 完整离线版，自动不含 3D 引擎，可直接单独拷走/分享） | `tools/media/build-offline-html.mjs --scene dc-motor` |

> 已按 ADR-044 摒弃重复打包的巨型单文件合集；三份原版基准已统一收拢至 `references/legacy/` 并受 `CONTENTS_AND_SHA256.json` 保护；`--lite` / `--ultra-lite` 仅作开发调试参数。

> 历史冻结包 `releases/rheostat-0.3.2.zip`（及其 `.sha256`，ADR-014/021 离线预览包）已于 2026-12-05 归档至本机 `_external/releases-archive/` 并移出 Git（可从归档目录或 Git 历史恢复）。

定版媒体（`electricity/<scene>/*.mp4|gif`）由 `pnpm export:media` 生成，**受两级门禁阻断**：`release.json` 当前为 `BLOCKED`（2026-12-05 重跑导出被 rheostat 30fps 重复帧门禁阻断，原因以该回执为准、鸽巢根因见 CHANGELOG 0.9.1），所以目录里没有定版媒体文件。批准状态以 `pnpm storyboard:list` / `pnpm storyboard:animatic:list` 与 `evidence/storyboard/*-gate.json` 回执为准。这是设计结果，不是缺失——未定版的镜头不应出现在读者找成品的地方（ADR-030）。

## 为什么删掉两份单文件 HTML 课件

`变阻器-滑动变阻器教学动画-最终正式版.html` 与 `变阻器-最终交付-01.html`（各 170 KB，同一 SHA256）曾作为"推荐主交付文件"放在这里。2026-11-08 复核后移出仓库，归档在 `_external/deliverables-archive/rejected-standalone-html/`（可用 `git log` 恢复）。它们同时违反了四条已写下的约束：

1. **第二份物理实现**：文件内自带 `getSliderContactHelixU()`、`WIRE_TURNS = 34`、`CYLINDER_RADIUS = 2.4`，而本仓 `assets/models/rheostat.source.json` 声明 `turns: 26`、`ceramicRadius: 1.18`。同名函数、不同常数——任何一侧改动都不会让另一侧失败。这与"接线拓扑和物理公式只在`src/domain/rheostat.ts` 实现一次"直接冲突。
2. **绕过 GLB 资产合同**：几何由 `THREE.CatmullRomCurve3` / `TubeGeometry` 在页面里程序化生成，不加载 `assets/models/rheostat.glb`。而 `AGENTS.md` 要求"画面内的几何必须在 `rheostat.glb` 与其 `source.json` 声明的稳定节点里"。
3. **从 CDN 加载运行时**：`cdn.tailwindcss.com`、`three.js r128`、`jsdelivr` 的 OrbitControls。既有不变量写的是"核心制作链不调用 CDN"，ADR-001 与 ADR-008 也明确拒绝 CDN。
4. **不由任何命令产生**：`package.json` 里没有它的构建入口，唯一相关的 `tools/capture-deliverables-v05.mjs`（已随 ADR-039 归档至 `_external/`，不在仓库）只对它截图、也未被任何脚本调用。读者无法判断这份文件对应哪版源码。

保留它等于在"成品位"放一份无法追溯、且与当前模型数值不一致的副本。历史内容仍在 Git 与归档目录里，恢复入口明确。

**2026-12-04 核对（ADR-042）**：上文描述的是 2026-11-08 移除的版本（175,146 B，SHA-256 `3cae9117…`，归档于 `_external/deliverables-archive/rejected-standalone-html/`）。本机 `deliverables/` 现存的同名文件是作者其后的离线版（815,664 B，SHA-256 `9D266797…672CD7`，与归档的 `变阻器-最终交付-13-等效文案精简.html` 字节一致）：three r128 与 OrbitControls 已内联、全文件无外链，并自带 `renderer` / `force-rendering` metas 与 WebGL 中文排查指引——第 3 条对现存版本不成立，第 1、2、4 条仍然成立。自 ADR-042 起，该文件是滑动变阻器 V3 重构的**内容与交互冻结基准**（不是交付物、不入库，被 `.gitignore` 忽略）。

## 离线交付形态与强制要求（ADR-041 / ADR-044）

正式交付采用 **“轻量离线目录包 + 独立单课文件”**（摒弃重复打包的巨型单文件合集与无 3D 阉割变体）：

| 形态 | 命令 | 产物 | 用途 |
|---|---|---|---|
| 多文件 Web 版 | `npm run build` | `dist/` | 预览、部署到局域网静态服务器 |
| 整套离线目录包 | `npm run build:deliverables` | `deliverables/PhysicsVizLab离线目录包/` | 整套 U 盘拷贝：双击 `index.html` 秒开，按需加载与切换销毁释放内存 |
| 独立单课离线版 | `npm run build:deliverables` | `deliverables/PhysicsVizLab合集/电学/{滑动变阻器,焦耳定律,直流电动机}.html` | 单课即插即用：拔网线直接打开 |

四条离线强制要求（由 `build-offline-html.mjs`、`build-catalog-pack.mjs` 与 `tests/e2e/offline-file.spec.ts` 机器核验）：

1. **零外网依赖**：禁止任何公网 CDN；e2e 以 `file://` 加载并 abort 一切 `http(s)` 请求后仍正常运行。
2. **滑动变阻器原版唯一真源**：`deliverables/滑动变阻器.html` 与目录包内变阻器均直接源自 `references/legacy/变阻器-滑动变阻器教学动画-最终正式版.html`（SHA-256 逐字节一致），禁止再用简化 `rheostat.glb` 冒充交互交付。
3. **双核极速模式优先**：自动注入 `renderer=webkit` / `force-rendering` / `X-UA-Compatible` metas 并由 e2e 断言。
4. **单课天然按需裁剪**：`焦耳定律.html` 与 `直流电动机.html` 构建时自动 tree-shake 掉 Three.js 与 GLB 字节。

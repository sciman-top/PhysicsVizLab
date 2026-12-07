# 交付物归宿

本目录只放**可由命令重建**的产物，以及历史发行包。它是"读者找成品"的位置，因此不得出现无法复现、或与本仓物理模型不一致的文件。

## 当前内容

| 路径 | 性质 | 来源 |
|---|---|---|
| `electricity/release.json` | 发布门禁标记 | `pnpm export:media` 写入；当前状态见该文件与 `storyboard/REVIEW.md`（可选视频导出轨） |
| `PhysicsVizLab合集/index.html` | gitignored 生成物：`corepack pnpm build:deliverables` / `corepack pnpm build:catalog` 一键重建（轻量合集总入口，按需加载下方独立动画、切走即销毁释放内存，ADR-044） | `tools/media/build-catalog-pack.mjs` |
| `PhysicsVizLab合集/许可与校验/` | gitignored 生成物：`corepack pnpm build:deliverables` / `corepack pnpm build:catalog` 同步写入的随包许可文本（`LICENSE.txt` / `CC-BY-NC-SA-4.0.txt` / `CONTENT_LICENSE.md` / `THIRD_PARTY_NOTICES.md`）与构建哈希回执 `BUILD_SHA256.json`（含全量源码输入摘要，可经 `corepack pnpm provenance:timestamp` 附加 RFC 3161 时间戳），保持合集根目录仅含 `index.html` 与专题文件夹（ADR-051/052/054） | `tools/media/build-catalog-pack.mjs` |
| `PhysicsVizLab合集/电学/滑动变阻器.html` | gitignored 生成物：`corepack pnpm build:deliverables` 一键重建（仓内 V3 源码与连续整杆 GLB 同源构建的独立 3D 离线版，ADR-042 / T12 S3 / ADR-052，可直接单独拷走/分享） | `tools/media/build-offline-html.mjs --scene rheostat` |
| `PhysicsVizLab合集/电学/焦耳定律.html` | gitignored 生成物：`corepack pnpm build:deliverables` 一键重建（独立 2D 德鲁德散射完整离线版，自动不含 3D 引擎，ADR-047/048/052，可直接单独拷走/分享） | `tools/media/build-offline-html.mjs --scene joule` |
| `PhysicsVizLab合集/电学/直流电动机.html` | gitignored 生成物：`corepack pnpm build:deliverables` 一键重建（仓内 3D GLB + Three.js 实时连续机电动力学完整离线版，ADR-051/052，可直接单独拷走/分享） | `tools/media/build-offline-html.mjs --scene dc-motor` |

> 已按 ADR-044 摒弃重复打包的巨型单文件合集及无 3D 阉割变体（`--lite` / `--ultra-lite` 已于 2026-12-06 下线归档）；三份早期原版基准统一收拢在 `references/legacy/` 并受 `CONTENTS_AND_SHA256.json` 只读保护，构建时旧成稿自动归档至 `_external/versions/<专题>/<动画名>/`（ADR-046）。

> 历史冻结包 `releases/rheostat-0.3.2.zip`（及其 `.sha256`，ADR-014/021 离线预览包）已于 2026-12-05 归档至本机 `_external/releases-archive/` 并移出 Git（可从归档目录或 Git 历史恢复）。

定版媒体（`electricity/<scene>/*.mp4|gif`）由 `corepack pnpm export:media` 生成并受两级门禁约束：**唯一权威以 `deliverables/electricity/release.json` 及 `evidence/storyboard/*-gate.json` 实时校验为准**（不在此文档静态记账）。只有 `release.json` 标记为 `RELEASED` 且其引用的两份 gate 回执 SHA-256 与当前磁盘回执一致时，对应媒体才可视为当前构建的定版成片；否则须先复审批准并重跑 `export:media`（ADR-030）。

## 为什么删掉两份单文件 HTML 课件

`变阻器-滑动变阻器教学动画-最终正式版.html` 与 `变阻器-最终交付-01.html`（各 170 KB，同一 SHA256）曾作为"推荐主交付文件"放在这里。2026-11-08 复核后移出仓库，归档在 `_external/deliverables-archive/rejected-standalone-html/`（可用 `git log` 恢复）。它们同时违反了四条已写下的约束：

1. **第二份物理实现**：文件内自带 `getSliderContactHelixU()`、`WIRE_TURNS = 34`、`CYLINDER_RADIUS = 2.4`，而本仓 `assets/models/rheostat.source.json` 声明 `turns: 26`、`ceramicRadius: 1.18`。同名函数、不同常数——任何一侧改动都不会让另一侧失败。这与"接线拓扑和物理公式只在`src/domain/rheostat.ts` 实现一次"直接冲突。
2. **绕过 GLB 资产合同**：几何由 `THREE.CatmullRomCurve3` / `TubeGeometry` 在页面里程序化生成，不加载 `assets/models/rheostat.glb`。而 `AGENTS.md` 要求"画面内的几何必须在 `rheostat.glb` 与其 `source.json` 声明的稳定节点里"。
3. **从 CDN 加载运行时**：`cdn.tailwindcss.com`、`three.js r128`、`jsdelivr` 的 OrbitControls。既有不变量写的是"核心制作链不调用 CDN"，ADR-001 与 ADR-008 也明确拒绝 CDN。
4. **不由任何命令产生**：`package.json` 里没有它的构建入口，唯一相关的 `tools/capture-deliverables-v05.mjs`（已随 ADR-039 归档至 `_external/`，不在仓库）只对它截图、也未被任何脚本调用。读者无法判断这份文件对应哪版源码。

保留它等于在"成品位"放一份无法追溯、且与当前模型数值不一致的副本。历史内容仍在 Git 与归档目录里，恢复入口明确。

**2026-12-04 核对（ADR-042）与 2026-12-06 收口（ADR-046）**：上文描述的是 2026-11-08 移除的版本（175,146 B，SHA-256 `3cae9117…`，归档于 `_external/deliverables-archive/rejected-standalone-html/`）。作者其后的离线版（815,664 B，SHA-256 `9D266797…672CD7`）曾作为滑动变阻器 V3 重构的**内容与交互冻结基准**，现已统一收拢至只读目录 `references/legacy/` 并受 `CONTENTS_AND_SHA256.json` 校验保护，`deliverables/` 下不再留存任何手工旧版单文件。

## 离线交付形态与强制要求（ADR-041 / ADR-044 / ADR-045）

正式交付采用 **“统一离线合集（轻量目录壳 + 独立单课文件）”**（摒弃重复打包的巨型单文件合集与无 3D 阉割变体）：

| 形态 | 命令 | 产物 | 用途 |
|---|---|---|---|
| 多文件 Web 版 | `corepack pnpm build` | `dist/` | 预览、部署到局域网静态服务器 |
| 整套离线合集 | `corepack pnpm build:deliverables` | `deliverables/PhysicsVizLab合集/` | 整套 U 盘拷贝：双击 `index.html` 秒开，按需加载与切换销毁释放内存 |
| 独立单课离线版 | `corepack pnpm build:deliverables` | `deliverables/PhysicsVizLab合集/电学/{滑动变阻器,焦耳定律,直流电动机}.html` | 单课即插即用：拔网线直接打开 |

四条离线强制要求（由 `build-offline-html.mjs`、`build-catalog-pack.mjs` 与 `tests/e2e/offline-file.spec.ts` 机器核验）：

1. **零外网依赖**：禁止任何公网 CDN；e2e 以 `file://` 加载并 abort 一切 `http(s)` 请求后仍正常运行。
2. **物理与源码单一真源**：《滑动变阻器》已自 T12 S3 起切换为仓内 V3 源码与连续整杆 GLB（`assets/models/candidates/rheostat-v3/`）同源构建，统一消费 `src/domain/rheostat.ts`；`references/legacy/` 原版仅作只读历史参照，禁止用未重构的简化 `rheostat.glb` 冒充交互交付。
3. **双核极速模式优先**：自动注入 `renderer=webkit` / `force-rendering` / `X-UA-Compatible` metas 并由 e2e 断言。
4. **单课天然按需裁剪与回执绑定**：2D 单课（如 `焦耳定律.html`）构建时自动 tree-shake 掉 Three.js 与 GLB 字节；3D 单课（`滑动变阻器.html`、`直流电动机.html`）仅内联自身 GLB；每次构建均在 `许可与校验/BUILD_SHA256.json` 输出哈希回执以绑定实测验收证据。

---
name: physics-interactive-lesson
description: >-
  Use when building, refactoring or tuning a standalone junior-high physics
  interactive lesson under scenes/<topic>/<slug>/ (初中物理交互单课/课件：物理建模、2D/3D
  渲染、离线打包与验收). Not for PPT, video or static diagrams.
---

# PhysicsVizLab 物理交互单课制作与优化工作流（ADR-057 起的单轨流程）

本技能将本仓已交付各课验证的**单轨离线优先架构、物理建模、2D/3D 实时渲染、URL 预设、自动化校验与瘦身离线交付**固化为可复用的 6 步工作流。

遇到数值仿真、粒子碰撞、3D rAF 卡顿、Blender 坐标映射、角色贴地运动学或大屏教学视觉问题时，按需阅读以下模块化参考（Progressive Disclosure）：
- [物理仿真、数值求解与科学边界红线](./references/pitfalls-simulation.md)：数值积分、粒子/电磁求解与教学边界；
- [3D 渲染、Blender 几何与 2D Canvas 性能红线](./references/pitfalls-3d-and-canvas.md)：Three.js/rAF 调度、运动学、核显优化与录制；
- [舞台排版、大屏交互、视觉配色与离线署名红线](./references/pitfalls-ui-and-delivery.md)：16:9 布局、公式排版、配色、瘦身交付与双层许可；
- [教学分镜前置卡](./references/pedagogical-shot-brief.md)：新课开工前 5 分钟锁定的立项模板（配合 `corepack pnpm scaffold:scene` 一键生成骨架）；
- [分学科科学求解基准与 PhET 迷思对照库](./references/subject-solvers-and-misconceptions.md)：三层模型声明与电/光/力/热高频迷思及求解基准；
- [视觉阶梯、镜头节奏与真实动作手感规范](./references/visual-ladder-and-motion.md)：5 阶 Visual Ladder、缓动/二阶阻尼手感、Mayer 十二原则对照与视觉自检闭环；
- 涉及 Blender 4.2+/4.5 LTS 参数化建模或 `assets/library/lab_kit.blend` 复用时，协同加载仓内技能 `.agents/skills/blender-physics-studio/SKILL.md`。

---

## Step 1｜立项前 4 步定型：单轨交付、物理本质与自动发现（ADR-057）

本项目**唯一主交付为同源双形态 HTML**（多文件 PWA 版 `dist/` + 统一离线合集 `deliverables/PhysicsVizLab合集/`），**已归档视频/分镜轨且明确排除生成式 AI 视频**。开工前锁定以下 4 项：

1. **列“参数 ↔ 物理机理载体”映射表**：每个用户可调物理参数必须在画面中有肉眼可见的专属机理载体（如 $R \leftrightarrow D \propto 1/\sqrt{R}$ 或有效绕线匝数；$P = I^2 R \leftrightarrow$ 晶格热度编码与振幅；$(u, f) \leftrightarrow$ 三条主光路与光屏散焦弥散圆）。禁止做假参数。
2. **按空间维度选定确定性引擎（能用 2D 讲透不硬上 3D）**：
   - 平面光路、受力/力学运动学、电路原理与 200–300 图元微观粒子优先用 **`Canvas 2D` + 确定性解析方程**，优先复用 `src/render/primitives2d/index.ts`（`drawArrowHeadOnSegment` / `drawRulerScale` / `drawHudCard`）与 `src/render/circuit2d/components.ts`；
   - 需要多角度观察空间结构、3D 装配或立体遮挡时，采用 **Blender 4.5 Python 参数化建模（优先复用 `assets/library/lab_kit.blend` 与 `tools/blender/pbr_materials.py`）→ 正式路径 `assets/models/<slug>/<slug>.glb` → `optimize:models`（`quantize + EXT_texture_webp`）→ 原生 Three.js + `ThreeSceneHost.ts`**。
3. **声明式自动发现（零手改注册表）**：
   - 在 `scenes/<topic>/<slug>/scene.json`（`schemaVersion: "1.2"`）中完整声明 `catalog.{order, topic, topicLabel, label, chapter, summary, tags, renderEngine, immersive, entry, exportName}` 及 3D `assets[]`（精确 `sizeBytes`、`sha256`）与 `modelSpec`；
   - 由 `tools/media/discover-scenes.mjs` 与 Vite 虚拟模块 `virtual:pvl-scenes` 自动注入前端注册表、离线并发打包、模型校验与断网署名验收，**禁止再去手改 `manifest.ts`、`registry.ts` 或 `build-subset.py` 文件列表**。
4. **前置定验收基线**：列出 3–5 组有独立依据的物理黄金用例（含基准、零输入或临界工况）；脚手架仅生成 S1 占位 API，归一化值与有限性测试不证明物理规律，完成模型与独立验证后才升级科学级别。

---

## Step 2｜纯物理内核实现（`src/domain/`）

遵守 `eslint.config.js` 强约束：**`src/domain/` 零 DOM / Canvas / React / `design/` 依赖**。

1. **确定性求解与时间推进（`src/domain/dynamics.ts` & `src/domain/solvers/`）**：使用 seeded PRNG（`mulberry32`，禁 `Math.random()`），优先复用学科解析原语（如 `optics2d.ts`）或 `dynamics.ts` 原语（`stepRK4Pair`、`stepThermalRelaxation`、`bisectZeroCrossing`、`scaleFrameDelta`）。
2. **物理方程与视觉映射分层**：先按单一公式求精确物理状态，只在最终输出层做有界单调视觉映射，并在 `scene.json` `nonInferences` 诚实声明不可推断边界。
3. **强制排查 [pitfalls-simulation.md](./references/pitfalls-simulation.md) 红线**：变频率振动只累加相角；定向加速粒子严禁径向等比限速；2D 散射用几何倾角消除贯通走廊。

---

## Step 3｜高性能渲染、共享 3D/2D 抽象与色彩分层（`src/design/` + `src/render/`）

1. **设计令牌与字体**：色值统一入 `src/design/tokens.ts`（支持 `heatIonRgb`、`divergingFieldRgb`、`OKABE_ITO_VECTORS`）；Canvas 文本经 `canvasFont()` / `canvasMathFont()` 绘制；`tools/fonts/build-subset.py` 已自动 glob 扫描 `src/render/` 与 `src/domain/`，新增中文画布文案后只需运行 `corepack pnpm fonts:build`。
2. **共享 3D 宿主与 2D 图元复用**：
   - 所有 3D 画布必须复用 `src/render/ThreeSceneHost.ts`（`createStudioRenderer` 统一 `AgXToneMapping`、`createStudioOrbitControls`、`createStudioGltfLoader`、`loadStudioGltf` 支持离线 `pvl-gz-asset:` 原生 `DecompressionStream('gzip')` 解压直载、`bindWebGLContextRecovery` 统一核显上下文丢失降级提示与恢复、`disposeObject`）、`src/render/studioLookDev.ts`（羽化柔光箱 IBL + `createThreePhysicalMaterial` 直读 `physicalMaterials.json`）、`src/render/qualityGovernor.ts`（双向自适应画质与 4K 像素预算封顶，须同步绑定 `scene.environmentIntensity`）及 `src/render/frameScheduler.ts`（`createSafeFrameLoop` 防重入）；
   - 所有 2D 画布优先复用 `src/render/primitives2d/index.ts` 与 `src/render/circuit2d/components.ts`。
3. **rAF 零重渲染、GLB 减重与离线解耦**：高频物理循环与拖拽保持在原生 `rAF` / `ref` 中；3D 模型经 `corepack pnpm build:models`（或 `optimize:models`）完成 `dedup + weld + quantize + prune + EXT_texture_webp`（ORM 无损 WebP / albedo q=90 WebP）并自动回写 `scene.json` 的 `sizeBytes` 与 `sha256`；离线单课由 `build-offline-html.mjs` 自动将 GLB 抽出 `<script type="module">` 写入独立 `gzip-base64` 载荷块（零 WASM、零同步大脚本解析峰值）。

---

## Step 4｜教室大屏极简 16:9 外壳、URL 预设（`src/scenes/` + `src/ui/`）

1. **统一外壳与共享交互原语**：
   - 复用 `StageFrame`、`LessonControlBar`、`useQualityMode`、`useLessonShortcuts`、`LessonNotesModal`（`PhysMath` 遵循 GB/T 3100–3102）及 `useSceneDirector` / `useStageMetrics`；
   - **标准化 URL 参数直达（ADR-058）**：接入 `src/runtime/urlPresets.ts`（`readMergedUrlParams` / `readUrlNumber` / `readUrlEnum` / `readUrlBoolean`），支持 PowerPoint / WPS 分页超链接直达任意教学预设状态；
   - **极简底栏（ADR-060）**：数据表与记录按钮已移出单课并归档，不在新课恢复 `ExperimentDataRecorder`。
   - **真离线 PWA（ADR-059）**：`vite.config.ts` 的 `pvlPrecacheSwPlugin` 在构建 `dist/` 时自动生成带内容哈希的全量预缓存 `sw.js`（HTML 与静态 chunk/GLB 均使用本版本 Cache-First；全部预缓存成功才安装，旧标签关闭后升级，ADR-061）。
2. **整页 16:9 固定逻辑画板、大屏触控与零遮挡红线（ADR-076）**：
   - 外壳 `src/App.tsx` 已统一将整页（顶栏 + 舞台 + 控制栏）锁定在 `1920×1080` 逻辑画板并由 `src/runtime/viewportScale.ts` 等比居中缩放（非 16:9 或高 DPI 屏上下/左右自动留深色边）；**画板内部严禁使用 `vw`/`vh`/`100vh` 与底栏 `flex-wrap: wrap`**，一律使用相对 `1920×1080` 的确定 `px` 尺寸；
   - 按钮 `min-height ≥ 38–42 px` + `touch-action: manipulation`，滑条 `touch-action: pan-x`，画布 `touch-action: none` 且全链路 `user-select: none`；
   - **教室后排字号下限（硬红线）**：面向 7–9 m 后排观看，在 `1920×1080` 逻辑画板上，常规叠加标签（极点、城市、物理量读数、状态徽章）统一 `19–22px`（3D 极标 `24–32px`），辅助提示微注不低于 `15px`，并配合高对比描边/半透底色与足够偏移避免压住标注点；
   - **缩放容器 Canvas 契约**：2D 绘图与 3D DOM/SVG 标注投影统一读 `clientWidth / clientHeight`（禁以 `getBoundingClientRect()` 充当逻辑画布尺寸）；2D 拖拽用 `clientToLogicalPoint()` 换算；所有渲染器须监听 `window.resize` 并用 `getEffectiveCanvasScale()` 计算 DPR；
   - 舞台在 4:3 / 16:10 / 21:9 / 150% DPI 缩放（含合集 `#embed=1` iframe）下**严格保持 16:9、零滚动条、底栏零换行零裁切、左上提示与左下边界微注永不重叠**。
3. **精简双层署名规范（ADR-057）**：
   - 版权信息唯一真源为 `src/design/attribution.json`（代码 MIT / 资产与内容 CC BY-NC-SA 4.0）；
   - 3D 教具在主视面融入可见铭牌/蚀刻并写入 GLB `asset.copyright`；2D 视图绘制与本体结构融为一体的铭牌贴图（`assets/nameplates/`，由 `corepack pnpm nameplates:build` 生成；该命令默认只比对不覆盖已提交贴图，见 ADR-072）；右下角保留共享 `<Watermark>`（独立单课常显，Web 版可开关）。**不再引入双语言 DCT 盲水印或 `KHR_xmp_json_ld` 打包器。**

---

## Step 5｜面向失败模式的物理与契约测试（`src/**/*.test.ts`）

1. 补齐物理黄金用例（零输入、控制变量、临界奇点）与 `src/domain/physicsFuzz.test.ts` 守恒/对称性 Fuzz 测试；
2. `src/contracts/scene-manifest.test.ts` 与 `attribution.test.ts` 自动覆盖所有新发现的 `scene.json` 与 3D 资产哈希；
3. 在 `tests/e2e/baseline.spec.ts` 补充新课加载、核心交互与 URL 参数直达用例；若含 3D/2D 物体拖拽，须复用 `src/render/threePointerDrag.ts` 与 `src/render/ThreeSceneHost.ts`（`computeAdaptiveDragPlane`），并在 `tests/e2e/drag-interactions.spec.ts` 补充真实浏览器鼠标拖拽断言。

---

## Step 6｜按改动取适用门禁、增量离线打包与视觉终检

1. **工程与资产门禁**：按根 `AGENTS.md` 的变更面选取下列适用命令；纯文档改动用链接、脚本与事实对照，不要求重建所有资产。
   ```powershell
   corepack pnpm lint
   corepack pnpm typecheck
   corepack pnpm test
   corepack pnpm deadcode
   corepack pnpm fonts:check
   corepack pnpm validate:models
   corepack pnpm validate:lab-library
   corepack pnpm verify:integrity
   ```
2. **构建与真实浏览器断网验收**（`deliverables/PhysicsVizLab合集/` 是未入 Git 的构建产物；任何影响课内渲染的源码改动完成后，必须先执行 `build:deliverables` 刷新离线单课包再交付或请用户查看）：
   ```powershell
   corepack pnpm build
   corepack pnpm build:deliverables      # 并发 + 单课内容哈希增量缓存，自动生成 PPT联动工具/
   corepack pnpm verify:attribution      # 自动遍历全部单课 1080p 断网截图 + 目录壳校验
   $env:PVL_SKIP_OFFLINE_BUILD='1'; corepack pnpm test:e2e
   ```
3. **1080p 实测截图肉眼复核（不可跳过）**：用宿主可用的图像查看工具查看 `_external/attribution-shots/<slug>-1080p-hidden-dom.png`，确认零控件重叠、零底栏裁切、零穿模/压缩伪影、隐藏角标后本体铭牌清晰可读、主体构图留白舒适。

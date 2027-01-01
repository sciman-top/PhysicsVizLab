---
name: physics-interactive-lesson
description: >-
  Use when building, refactoring or tuning a standalone junior-high physics
  interactive lesson under scenes/<topic>/<slug>/ (初中物理交互单课/课件：物理建模、2D/3D
  渲染、离线打包与验收). Not for PPT, video or static diagrams.
---

# PhysicsVizLab 物理交互单课制作与优化工作流

本技能固化单轨离线优先架构、物理建模、2D/3D 实时渲染、URL 预设与验证闭环（完整交付与门禁分层见根 `AGENTS.md`）。

> **按需加载参考（Progressive Disclosure）**：
> - [pitfalls-simulation.md](./references/pitfalls-simulation.md)：数值积分、粒子/电磁/光学求解与科学边界红线；
> - [pitfalls-3d-and-canvas.md](./references/pitfalls-3d-and-canvas.md)：Three.js/rAF 调度、多 Pass、GLSL 与核显性能红线；
> - [pitfalls-ui-and-delivery.md](./references/pitfalls-ui-and-delivery.md)：16:9 逻辑画板、大屏触控交互、离线解耦打包与双层署名；
> - [subject-solvers-and-misconceptions.md](./references/subject-solvers-and-misconceptions.md)：电/光/力/热/磁高频教学迷思与求解基准；
> - [visual-ladder-and-motion.md](./references/visual-ladder-and-motion.md)：5 阶 Visual Ladder、动作来源三分法、3D 棚拍质感与减弱动效；
> - 涉及 Blender 4.5 参数化建模或 `assets/library/lab_kit.blend` 复用时，协同加载 [blender-physics-studio](../blender-physics-studio/SKILL.md)。

---

## Step 1｜立项前 5 步定型与复杂度闸门
1. **一课一核心心智模型（防“超级单课”）**：单课只承载 1 套核心物理引擎；若出现第二套独立物理模型（如薄透镜 vs 厚透镜 Snell、光具座 vs 眼睛屈光）或重角色资产，**立项第 0 天直接拆为独立单课**并通过目录壳串联。预算红线：新课根 `*Lesson.tsx` `<= 600` 行（由 `src/contracts/architecture-fitness.test.ts` 守门）、单文件软上限 `600` / 硬上限 `1000` 行、离线单课 HTML 目标 `<= 1.5 MB`。
2. **参数 ↔ 物理机理载体**：每个可调参数必须在画面中有肉眼可见的专属机理载体，禁止做假参数；前置列出 3–5 组有独立依据的物理黄金用例（基准、零输入、临界工况）。
3. **按空间维度选引擎**：平面光路/受力/电路/200–300 粒子优先 `Canvas 2D`（复用 `src/render/primitives2d/index.ts` 与 `src/render/circuit2d/components.ts`）；需要空间结构与立体遮挡时走 Blender 4.5 → `assets/models/<slug>/<slug>.glb` → `optimize:models` → 原生 Three.js。
4. **声明式自动发现**：在 `scenes/<topic>/<slug>/scene.json`（`schemaVersion: "1.2"`）声明 `catalog`、`inputs`、`assumptions`、`nonInferences`、`clockMapping` 与 3D `assets[]`（精确 `sizeBytes`/`sha256`）+ `modelSpec`；由 `virtual:pvl-scenes` 自动注册，禁止手写第二份注册表。
5. **单轨交付边界与垂直切片**：同源服务 `dist/`（Web/PWA）与 `deliverables/PhysicsVizLab合集/`（`file://` 零外网离线单课），明确排除生成式 AI 视频（ADR-049）；按 `① 纯物理+单测 → ② 最小渲染骨架 → ③ 状态机与 UI → ④ 离线打包与 E2E` 垂直切片提交，严禁巨石合入。

---

## Step 2｜纯物理内核（`src/domain/`）
严格遵守 `eslint.config.js`：**`src/domain/` 零 DOM / Canvas / React / `design/` 依赖**。
1. **确定性推进**：使用 seeded PRNG（`mulberry32`，禁 `Math.random()`），优先复用 `src/domain/dynamics.ts`（`stepRK4Pair`、`stepThermalRelaxation`、`bisectZeroCrossing`、`scaleFrameDelta`）及学科求解器（如 `src/domain/optics/optics2d.ts`）。
2. **物理与视觉分层（单一派生快照）**：先按精确公式求解物理量，输出只读派生快照（含归一化几何/符号与 Shader Uniform 打包输入），UI 读数、3D 位置与 GLSL 着色共用同一真源，严禁渲染层重算常量；并在 `nonInferences` 诚实声明简化边界（“三不混”审校见 `docs/03_物理教学科学性规范.md`）。
3. **先状态机、后写 UI**：凡涉及 `>= 2` 种互斥模式或超过 8 个联动状态，第 1 天即抽离纯函数 `lessonReducer.ts` + 单测，并用判别联合（Discriminated Union）表达互斥模式，消灭平铺布尔爆炸与事后快照补丁；高频帧态与拖拽严禁进入 React（`src/scenes/` 禁止裸 `requestAnimationFrame`）。

---

## Step 3｜渲染、共享宿主与色彩分层（`src/design/` + `src/render/`）
1. **设计令牌与字体**：色值统一入 `src/design/tokens.ts`（`heatIonRgb`、`divergingFieldRgb`、`OKABE_ITO_VECTORS`）；Canvas 文本经 `canvasFont()` / `canvasMathFont()` 绘制；新增中文画布文案后运行 `corepack pnpm fonts:build`。
2. **强制复用共享 3D/2D 底座**：
   - `src/render/ThreeSceneHost.ts`（`createStudioRenderer` 统一 `AgXToneMapping`/`PCFShadowMap` 与可选按需阴影 `shadowAutoUpdate: false`、`createStudioOrbitControls`、`loadStudioGltf` 支持离线 `pvl-gz-asset:` 解压、`bindWebGLContextRecovery`、`disposeObject`、`computeAdaptiveDragPlane`）；
   - `src/render/studioLookDev.ts`（柔光箱 IBL + CC0 HDRI 升级 + `createLabMicroSurfaceMaps` + `createLabStudioTabletop` + `createPedagogicalVectorMaterial` + `createThreePhysicalMaterial`）；
   - `src/render/cameraMotionRig.ts`（全仓共享临界阻尼相机过渡）、`src/render/qualityGovernor.ts`（双向自适应画质，同步绑定 `scene.environmentIntensity`）、`src/render/frameScheduler.ts`（`createSafeFrameLoop` 防重入）、`src/render/threePointerDrag.ts`。
3. **零重渲染与离线解耦**：高频仿真与拖拽留在 `rAF`/`ref` 中；3D 模型经 `corepack pnpm build:models`（或 `optimize:models`）完成量化+WebP 压缩并回写 `scene.json`；离线单课由 `build-offline-html.mjs` 将 GLB 抽为 gzip-base64 载荷块（零 WASM）。

---

## Step 4｜极简 16:9 教室外壳与 URL 预设（`src/scenes/` + `src/ui/`）
1. **统一外壳与交互克制**：复用 `StageFrame`、`LessonControlBar`、`useQualityMode`、`useLessonShortcuts`、`LessonNotesModal`（`PhysMath` 遵循 GB/T 3100–3102）、`useSceneDirector`、`useStageMetrics` 与 `src/runtime/urlPresets.ts`（URL 参数直达任意合法课堂状态）。**硬红线**：实验记录表已按 ADR-060 退役，不在新课恢复；**不做课堂提问/遮罩揭示模式，不升级为多步骤探究实验台**（除非作者明确主动提出）。
2. **整页 16:9 固定逻辑画板（ADR-076）**：`src/App.tsx` + `src/runtime/viewportScale.ts` 锁定 `1920×1080` 逻辑画板等比留边；内部禁 `vw`/`vh`/`100vh` 与底栏 `flex-wrap`；2D/3D 投影统一读 `clientWidth/clientHeight` + `clientToLogicalPoint()` + `getEffectiveCanvasScale()`。
3. **大屏可读性与署名**：常规叠加标签 `19–22px`（3D 极标 `24–32px`），辅助微注 `>= 15px`；按钮 `min-height >= 38–42px` + `touch-action` + 全链路 `user-select: none`；署名真源为 `src/design/attribution.json`，五层零损耗署名与铭牌保护边界见 `docs/04_资产与视觉交互规范.md`。

---

## Step 5｜测试与验证闭环
1. **物理、跨层与语义 E2E 测试**：
   - 补齐黄金用例与 `src/domain/physicsFuzz.test.ts` 守恒/对称性 Fuzz 测试；涉及自定义物理 GLSL 着色器时，把 Uniform 打包抽为纯函数并配 CPU vs Shader 成对矩阵单测；
   - `tests/e2e/baseline.spec.ts`（及拖拽课 `drag-interactions.spec.ts`）补齐 3 项最小语义门禁：**① 状态迁移闭环**（默认态 → 全模式切换 → 极值边界 → 复位）、**② 交互契约**（拖拽与 OrbitControls 视角旋转确实生效，无隐形 hitbox 劫持）、**③ 关键物理画面断言**（核心工况画布区域/特征差异，不止于“无报错”）。
2. **门禁分层（与 `AGENTS.md` C 节同源）**：
   - **日常快车道**：`corepack pnpm typecheck` → `corepack pnpm lint` → 定向 `corepack pnpm test <dir>` → `corepack pnpm build:scene <slug>`（涉中文文案加 `fonts:check`，涉 GLB 加 `validate:models`）；
   - **发版与 CI 兜底**：全量 `test`、`deadcode`、`build`、`build:deliverables`、`verify:attribution`（目视复核 `_external/attribution-shots/<slug>-1080p-hidden-dom.png`）、`test:e2e`、`validate:lab-library`、`verify:integrity`。

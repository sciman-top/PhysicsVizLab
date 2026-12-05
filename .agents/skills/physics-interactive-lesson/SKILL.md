---
name: physics-interactive-lesson
description: >-
  Use this skill when designing, building, refactoring, or visually tuning any
  standalone junior-high physics interactive lesson in PhysicsVizLab (e.g.
  Joule's Law, DC Motor, Rheostat, or new mechanics/optics/thermodynamics/electricity
  lessons) and packaging it into `deliverables/PhysicsVizLab合集/`.
---

# PhysicsVizLab 物理交互单课制作与优化工作流

本技能把本仓经《焦耳定律》（2D 微观粒子，ADR-047）、《滑动变阻器 V3》（3D Blender/Three.js 工业实物 + 2D 混合电路，ADR-042）与离线合集（ADR-044/045/046）验证的**物理建模、2D/3D 实时渲染、防踩坑教训、自动化测试与瘦身离线交付**固化为可复用的 6 步工作流。

遇到数值仿真、粒子碰撞、3D rAF 卡顿、Blender 坐标映射、角色贴地运动学或大屏教学视觉问题时，先按需阅读 [物理与视觉经验教训清单](./references/physics-pitfalls.md)。

---

## Step 1｜物理本质、视觉载体与 2D/3D 选型（开工前必做）

1. **列“参数 ↔ 物理机理载体”映射表**：每个提供给用户调节的物理参数必须在画面中有肉眼可见的专属物理机理载体（例如：电阻 $R \leftrightarrow$ 截面积 $D \propto 1/\sqrt{R}$ 或变阻器有效绕线匝数；电热功率 $P = I^2 R \leftrightarrow$ 晶格色温与振动；串联电路阻值 $\leftrightarrow$ 灯泡起辉与亮度）。禁止出现“改滑块却看不到物理机制变化”的假参数。
2. **2D vs 3D 技术选型与旧版保真红线**：
   - 200–300 图元的微观粒子/2D 实物电路优先用 `Canvas 2D`（复用 `src/render/circuit2d/components.ts`），体积轻且 60fps；
   - 需要多角度观察空间结构、3D 装配或立体绕线时，采用 **Blender Python 参数化建模 → GLB (PBR + 烘焙贴图/铭牌) → 原生 Three.js WebGL2**；
   - 重构既有教学动画时，必须先冻结并完整还原原版交互心智与物理机制（如外接导线、方向箭头、全页面可直拖滑片、完整实物电路），**严禁改外观时丢失原版核心功能**。
3. **明确时间语义、双轨边界与命名真源**：
   - 稳态规律（如 $P = I^2 R$）由物理量瞬时驱动；时间演化/路径动画（如电流寻径、机械转动）按真实物理弧长与速度积分，不硬切百分比时间片；
   - 课堂独立单课（`__PVL_ONLY_SCENE__`）与 `?render=1` 媒体成片轨保持隔离，**不得覆盖受保护正式资产（`assets/models/rheostat.*`、`storyboard/shots.json`）**；
   - 对外课名统一在 `scenes/<topic>/<scene>/scene.json` 的 `catalog.label` 中声明，并同步 `src/App.tsx` 的 `STANDALONE_TITLES`。

---

## Step 2｜纯物理内核实现（`src/domain/`）

遵守 `eslint.config.js` 分层约束：**`src/domain/` 零 DOM / Canvas / React / `design/` 依赖**。

1. **确定性与固定子步进**：使用 seeded PRNG（如 `mulberry32`，禁止 `Math.random()`），通过固定时间子步进（如 `SUBSTEP_DT = 1 / 180`）保证 `2×` 播放速度下粒子不穿透、积分不发散。
2. **物理方程与像素映射分层**：先按严格物理公式求解（守恒、比例、几何关系），只在最终输出给渲染层时做有界单调饱和压缩（如色带 `[0, 1]`、防穿模最大振幅）。
3. **强制过一遍防踩坑红线**（详见 [physics-pitfalls.md](./references/physics-pitfalls.md)）：
   - 变频率振动**只累加相角** `phase += omega * dt`，严禁 `sin(t * omega(t))`；
   - 受单向场加速的粒子**严禁径向等比限速**（会压死垂直速度分量退化成直线）；
   - 2D 散射晶格用几何倾角/密排消除贯通走廊，**拒绝空气中幽灵随机转向**。

---

## Step 3｜高性能零重渲染画布、3D 建模规范与色彩分层（`src/design/` + `src/render/` + `tools/blender/`）

1. **设计令牌单一真源与复用库**：
   - 新增色值与色带函数放入 `src/design/tokens.ts`（6 位 hex，补 `tokens.test.ts`）；
   - 2D 实物电学元件（电池盒、铜刀闸开关、物理色温小灯泡、黄铜端子）统一复用 `src/render/circuit2d/components.ts`，避免跨课重复手绘。
2. **独立 60fps `rAF` 闭环 + 防重入调度锁（红线）**：
   - 动画运行、骨骼步态、SVG 标注投影、滑片 3D 拖拽必须留在原生 `rAF` 与 DOM `ref` 中，**0 次每帧 React `setState`**；
   - 凡结合 `OrbitControls` 按需渲染的 3D 场景，**必须使用 `src/render/frameScheduler.ts`（`createSafeFrameLoop`）的 `inTick` 防重入锁**，彻底杜绝 `controls.update()` 触发 `'change'` 引发的 $2^N$ rAF 分裂风暴。
3. **3D 资产、同源数学与零滑步运动学**：
   - Blender 参数化脚本（`tools/blender/`）须配套领域专项结构校验器（如 `validate-rheostat-v3.mjs`：整杆连续切片、套筒净空、中线触点、100% UV 与实绑贴图），不只满足 `gltf-validator` 0 错；
   - Blender（Z-up）与 Three.js（Y-up）共享同一套绕线、端引线弧段与表面接触高度公式；动态高亮用预构建几何体 + `O(1)` `setDrawRange()`，严禁帧内重建 `TubeGeometry`；
   - 3D 角色运动采用**真实外表面 3D 弧长分速 + 累计弧长步态 + 正向运动学解析贴地**，并拆分为独立可单测模块（避免单文件超 600 行巨石化）。
4. **2D 离屏精灵缓存与轨迹降噪**：对高频径向渐变球体/光晕按状态分桶做 2× 超采样离屏 `<canvas>` 缓存；粒子动画用纯净发光微粒 + 可开关的单颗高对比示踪轨迹。

---

## Step 4｜教室大屏极简 16:9 独立单课外壳（`src/scenes/` + `src/styles.css`）

严格遵守 **ADR-045** 与教室后排可读性规范：
- **大字号与极简文案**：单屏主读数 ≥ `36 px` 粗体、四格核心读数 ≥ `26 px` 粗体、3D 标注 ≥ `22 px` 粗体；去掉冗余解释副句与遮挡气泡，空间完全让给物理主体，右下角保留作者水印；
- **构图与交互**：初始默认正中摆正视角；点击部件标签执行原地高亮脉冲，不强行放大或拉偏相机；外接箭头内收安全区；凡展示滑片 `P` 的 3D/2D 页面均支持鼠标直接拖动滑片；
- 舞台锁定 `16:9` 且视口零垂直滚动条，下方仅保留单行紧凑控制栏（含倍速与核心参数）。

---

## Step 5｜物理规律、运动学与长时回归单测（`src/**/*.test.ts`）

除确定性与边界检查外，必须按场景类型编写行为级回归测试：
1. **核心物理规律断言**：零输入基准、控制变量倍率关系（如 $I \times 2$ vs $R \times 2$）、串联灯泡欧姆定律与白炽灯可见光起辉阈值（大阻值有电流但亮度归零）。
2. **2D 长时统计回归（120 s）**：在极值与常规参数下连续步进 `120 s`，验证不穿模、不退化为直线、变参不冻结。
3. **3D 运动学与调度单测**：验证螺旋绕向、鞋底解析贴地与后屈膝、全接法相位单调无跳变、外接触面真实 3D 线速度比，以及 `createSafeFrameLoop` 在 `tick` 中重入不分裂 rAF。

---

## Step 6｜全量门禁、瘦身打包与近景实机截图验收

1. **静态、模型与单元门禁**：
   - `corepack pnpm typecheck`、`corepack pnpm lint`、`corepack pnpm test`、`corepack pnpm deadcode`
   - 3D 场景必跑专项结构校验（如 `corepack pnpm validate:model:v3`）；改工作台/成片中文文案加 `fonts:build` 与 `fonts:check`。
2. **构建离线合集与单课 HTML**：
   - 运行 `corepack pnpm build:deliverables`（或变阻器一键质检 `corepack pnpm verify:lesson:rheostat`），旧版自动归档至 `_external/versions/<专题>/<动画名>/`。
   - 改名或增删单课须同步 `tests/e2e/offline-file.spec.ts` 与 `deliverables/README.md`，并跑通 `corepack pnpm test:e2e`。
3. **Playwright 断网实机 + 超近景目视验收（不可跳过）**：
   - 以 `file:///` 断网拦截外部请求打开合集与目标 `<动画名>.html`，至少抓取 **3 组典型工况**（3D 复杂单课抓全模式总览 + **关键部件/角色超近景特写**）并用 `read_file` 肉眼逐帧核验：**零报错、零外网请求、零滚动条、无头盔压眼/穿模/断头引线、60fps 无卡顿、后排字号清晰**。

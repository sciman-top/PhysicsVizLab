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

遇到数值仿真、粒子碰撞、3D rAF 卡顿、Blender 坐标映射、角色贴地运动学或大屏教学视觉问题时，先按需阅读 [物理与视觉经验教训清单](./references/physics-pitfalls.md)；启动新课题前，按 [教学分镜前置卡](./references/pedagogical-shot-brief.md) 锁定认知误区、临界磁吸与同色公式映射；涉及 Blender 4.x+ 建模或电影级离线渲染时，协同加载仓内技能 `.agents/skills/blender-physics-studio/SKILL.md`。

---

## Step 1｜立项前 5 步定型：交付形态、物理本质与确定性选型（开工前必做，ADR-049）

本项目**明确排除生成式 AI 视频（如 Flow / Veo 等）**，专注于确定性、可编程、可验收的物理动画架构。开工写代码或建模型前，必须按序锁定以下 5 项：

1. **先定交付形态（Output Mode）**：明确本课属于 `A. 课堂交互单课`（16:9 零 CDN 离线单 HTML）、`B. 确定性分镜成片`（逐帧渲染 MP4）还是 `C. 同源双轨`（优先：同一物理真源 + Web 渲染引擎同时承载交互与逐帧导出），避免后期跨形态返工。
2. **列“参数 ↔ 物理机理载体”映射表**：每个提供给用户调节的物理参数必须在画面中有肉眼可见的专属物理机理载体（例如：电阻 $R \leftrightarrow$ 截面积 $D \propto 1/\sqrt{R}$ 或变阻器有效绕线匝数；电热功率 $P = I^2 R \leftrightarrow$ 晶格伪彩色热度编码与振动；串联电路阻值 $\leftrightarrow$ 灯泡起辉与亮度）。禁止出现“改滑块却看不到物理机制变化”的假参数。
3. **按空间维度选定确定性引擎与旧版保真红线（能用 2D 讲透不硬上 3D）**：
   - 平面光路（凸透镜）、受力/力学运动学、电路原理与实验数据曲线联动优先用 **`SVG / Canvas 2D` + 确定性解析方程**（慎用通用刚体物理引擎以防临界点抖动漂移）；
   - 200–300 图元的微观粒子/2D 实物电路优先用 `Canvas 2D`（复用 `src/render/circuit2d/components.ts`），体积轻且 60fps；千级以上粒子/波动场再用 `Three.js InstancedMesh + GLSL/TSL Shader`；
   - 需要多角度观察空间结构、3D 装配或立体绕线时，采用 **Blender Python 参数化建模 → GLB（克制 PBR + 烘焙贴图/铭牌）→ 原生 Three.js WebGL2**（教学清晰度优先于过度写实反光）；
   - 重构既有教学动画时，必须先冻结并完整还原原版交互心智与物理机制（如外接导线、方向箭头、全页面可直拖滑片、完整实物电路），**严禁改外观时丢失原版核心功能**。
4. **明确时间语义、双轨边界与命名真源**：
   - 稳态规律（如 $P = I^2 R$）由物理量瞬时驱动；时间演化/路径动画（如电流寻径、机械转动）按真实物理弧长与速度积分，不硬切百分比时间片；
   - 课堂独立单课（`__PVL_ONLY_SCENE__`）与 `?render=1` 媒体成片轨保持隔离，**不得覆盖受保护正式资产（`assets/models/rheostat.*`、`storyboard/shots.json`）**；
   - 对外课名统一在 `scenes/<topic>/<scene>/scene.json` 的 `catalog.label` 中声明，并同步 `src/App.tsx` 的 `STANDALONE_TITLES`。
5. **前置定验收基线**：开工前即列出 3～5 组物理黄金用例（含零输入与临界工况）及必检关键帧/超近景视角清单，作为 Step 5–6 的验收合同。

---

## Step 2｜纯物理内核实现（`src/domain/`）

遵守 `eslint.config.js` 分层约束：**`src/domain/` 零 DOM / Canvas / React / `design/` 依赖**。

1. **确定性双 API、高精度积分与公共动力学底座（`src/domain/dynamics.ts`）**：使用 seeded PRNG（如 `mulberry32`，禁止 `Math.random()`），优先复用 `src/domain/dynamics.ts` 的零 GC 原语——转动/振子/力学微分方程使用 **RK4（`stepRK4Pair`）** 或辛欧拉，热/电弛豫使用解析精确的**一阶指数/非对称热弛豫（`stepFirstOrderRelaxation` / `stepThermalRelaxation`）**，高刷实时交互画布使用 **Glenn Fiedler 固定步长累加与状态插值（`createFixedTimestepAccumulator` / `consumeFixedTimestep` / `lerpAngle`）**，保证 `2×` 播放速度不穿透、120/144Hz 屏幕无微抖。同时区分两类驱动：**成片/工作台轨**提供纯函数 `evaluate(t)` 确保任意时间点可重建；**独立单课交互轨**须导出连续状态机（`create*SimState` / `step*SimState` / `snapshot*SimState`），确保中途手动换向或反转极性时保留惯性、绝不从 `t = 0` 重算发生时空瞬移。
2. **物理方程与像素映射分层（半涌现混合模型 + 物理因果联动）**：先按严格物理公式求解（守恒、比例、几何关系；微观瞬态回弹与火花严格由真实超额动能 $\Delta E_{\mathrm{k}}$ 驱动，简谐晶格保持恒定固有频率 $\omega_0$ 并引入最近邻弹性声子耦合；电动机同步输出有效力臂 `leverArmFactor`、反电动势电流衰减 `effectiveCurrentRatio` 与换向缝隙电刷微火花 `commutationSpark`），只在最终输出给渲染层时做有界单调饱和压缩（如色带 `[0, 1]`、防穿模最大振幅）。
3. **强制过一遍防踩坑红线**（详见 [physics-pitfalls.md](./references/physics-pitfalls.md)）：
   - 变频率振动**只累加相角** `phase += omega * dt`，严禁 `sin(t * omega(t))`；
   - 受单向场加速的粒子**严禁径向等比限速**（会压死垂直速度分量退化成直线）；
   - 2D 散射晶格用几何倾角/密排消除贯通走廊，**拒绝空气中幽灵随机转向**。

---

## Step 3｜高性能零重渲染画布、3D 建模规范与色彩分层（`src/design/` + `src/render/` + `tools/blender/`）

1. **设计令牌单一真源与复用库**：
   - 新增色值与色带函数放入 `src/design/tokens.ts`（6 位 hex，补 `tokens.test.ts`）；Canvas 物理量符号统一经 `canvasMathFont()` 以数学衬线斜体（标量）或粗斜体（矢量）绘制，并与无衬线中文测宽混排，消灭无衬线竖杠 `I`；
   - 2D 实物电学元件（电池盒、铜刀闸开关、物理色温小灯泡、黄铜端子）统一复用 `src/render/circuit2d/components.ts`，避免跨课重复手绘。
2. **独立 60fps `rAF` 闭环、后台休眠与教室一体机画质护航（ADR-050 红线）**：
   - 动画运行、骨骼步态、SVG 标注投影、滑片 3D 拖拽必须留在原生 `rAF` 与 DOM `ref` 中，**0 次每帧 React `setState`**，主循环内严禁 `new Vector3/Matrix4` 产生 GC 抖动；
   - 所有 2D/2.5D/3D 独立单课统一复用 `src/render/qualityGovernor.ts` 的 `computeCappedPixelRatio`（封顶 4K 核显像素填充率）与 `bindPageVisibilityPause`（切回 PPT 时后台零功耗休眠）；3D 场景接入 `createQualityGovernor` 实现持续超帧时自动降档与手动画质档位切换；
   - 凡结合 `OrbitControls` 按需渲染的 3D 场景，**必须使用 `src/render/frameScheduler.ts`（`createSafeFrameLoop`）的 `inTick` 防重入锁**，彻底杜绝 `controls.update()` 触发 `'change'` 引发的 $2^N$ rAF 分裂风暴。
3. **3D 教具棚拍 LookDev、同源数学与零滑步运动学**：
   - 3D 交互单课统一复用 `src/render/studioLookDev.ts`（定制教学柔光箱 IBL `createTeachingStudioEnv` + 零 `shadowMap` 开销的接地接触软阴影 `createLabBenchContactShadow` + `tunePhysicalLabMaterials`）；凡涉及 3D 旋转遮挡的新机电课题优先采用轻量正交 Three.js 而非手工 2.5D 深度偏置排序；
   - Blender 参数化脚本（`tools/blender/`）须配套领域专项结构校验器（如 `validate-rheostat-v3.mjs`：整杆连续切片、套筒净空、中线触点、100% UV 与实绑贴图），并用 `tools/models/optimize-glb.mjs` 定期做网格体量预算审计（保护 100% UV `keepAttributes: true`）；
   - Blender（Z-up）与 Three.js（Y-up）共享同一套绕线、端引线弧段与表面接触高度公式；动态高亮用预构建几何体 + `O(1)` `setDrawRange()`，严禁帧内重建 `TubeGeometry`；
   - 3D 角色运动与镜头采用**弧长参数化 $C^1$ 曲线 + 拐点平滑过渡 + 四元数 `slerp` + 累计弧长步态 + 正向运动学解析贴地**，3D 机位预设过渡统一采用 `src/domain/dynamics.ts` 的 **t3ssel8r 二阶弹簧阻尼动力学（`createSecondOrderVec3` / `stepSecondOrderVec3`）** 以保证不同刷新率下手感一致，并拆分为独立可单测模块（避免单文件超 600 行巨石化）；如需电影级离线播片，经 `tools/blender/export-physics-trajectory.mjs` 从 `src/domain/` 导出确定性 24fps 轨迹 JSON 驱动 `render_cinema_shot.py`。
   - 2D 实物元件动态响应须符合真实物理时间常数（如白炽钨丝采用 `stepThermalRelaxation` 的非对称升温 `~75 ms` / 冷却余晖 `~145 ms`，并在收敛后自动休眠零 CPU 占用）。
4. **2D 离屏精灵缓存与轨迹降噪**：对高频径向渐变球体/光晕按状态分桶做 2× 超采样离屏 `<canvas>` 缓存；粒子动画用纯净发光微粒 + 可开关的单颗高对比示踪轨迹。

---

## Step 4｜教室大屏极简 16:9 独立单课外壳（`src/scenes/` + `src/styles.css`）

严格遵守 **ADR-045** 与教室后排可读性规范：
- **大字号与极简克制红线**：单屏主读数 ≥ `36 px` 粗体、四格核心读数 ≥ `26 px` 粗体、3D 标注 ≥ `22 px` 粗体；**宁少勿多**——无真实声学教学需求不加喇叭/音效按钮，支持鼠标自由旋转的 3D 画布不加冗余“视角”切换，去掉装饰性 Emoji 与重复提示词（如四格卡片直接写 `AP: 10.0 Ω` / `AB: 20.0 Ω` / `CD: 0.0 Ω`），空间完全让给物理主体，右下角保留作者水印；
- **固定导航位与全链路防误选拖动**：顶部公共模式标签须固定左对齐、模式专属工具与最右侧常驻按钮（如 `原理说明`）固定右对齐，确保切换任意模式公共标签 **0 px 位移**；合集目录壳、单课根容器与 Canvas 必须默认全链路 `user-select: none`、拦截 `dragstart` 并在画布 `pointerdown` 时清除选区（仅搜索框与说明弹窗正文保留 `user-select: text`），彻底杜绝“鼠标拖动变拖选网页文字”；
- **构图与交互**：初始默认正中摆正视角；点击部件标签执行原地高亮脉冲，不强行放大或拉偏相机；外接箭头内收安全区；凡展示滑片 `P` 的 3D/2D 页面均支持鼠标直接拖动滑片；
- 舞台锁定 `16:9` 且视口零垂直滚动条，下方仅保留单行紧凑控制栏（含倍速与核心参数）；
- **按需弹出式科学说明弹窗（ADR-047 补全 ADR-045）**：所有独立单课统一复用 `src/ui/LessonNotesModal.tsx` 与 `src/ui/PhysMath.tsx`（遵循 GB/T 3100–3102：标量物理量衬线斜体、矢量粗斜体，单位/粒子/几何点/说明下标一律正体；核心物理量通过 `tone` 与 `src/design/tokens.ts` 画面语义色保持**同色公式映射**；Canvas 物理量经 `canvasMathFont()` 绘制），主画面默认零文字干扰，栏位提供轻量 `原理说明` 按钮（`role="dialog"`，支持遮罩/`Esc` 关闭且打开时屏蔽 `Space` 快捷键），以精简三段式呈现：① 易产生认知困惑现象的宏观+微观/核心机制释疑；② 核心物理公式与视觉编码；③ 面向初中教学的模型简化与科学边界（须通过 `docs/03` **“三不混”审校**：不把伪彩色/功率视觉编码写成物理色温或温度、不把视觉夸张写成物理原理、不把量子/经典概念或电子/电流方向混用）。

---

## Step 5｜物理规律、运动学与长时回归单测（`src/**/*.test.ts`）

除确定性与边界检查外，必须按场景类型编写行为级回归测试：
1. **核心物理规律断言**：零输入基准、控制变量倍率关系（如 $I \times 2$ vs $R \times 2$）、恒频简谐与超额动能碰撞激发、实时中途换向/反转极性保惯性零瞬移、串联灯泡欧姆定律与白炽灯可见光起辉阈值（大阻值有电流但亮度归零）。
2. **2D 长时统计回归（120 s）**：在极值与常规参数下连续步进 `120 s`，验证不穿模、不退化为直线、变参不冻结。
3. **3D 运动学、连续性与调度单测**：验证螺旋绕向、鞋底解析贴地与后屈膝、全接法相位单调无跳变、外接触面真实 3D 线速度比、**分段拐点无 $90^\circ$ 单帧瞬跳**、RK4 能量守恒与声子近邻传递，以及 `createSafeFrameLoop` 在 `tick` 中重入不分裂 rAF。

---

## Step 6｜全量门禁、瘦身打包与近景实机截图验收

1. **静态、模型与单元门禁**：
   - `corepack pnpm typecheck`、`corepack pnpm lint`、`corepack pnpm test`、`corepack pnpm deadcode`
   - 3D 场景必跑专项结构校验（如 `corepack pnpm validate:model:v3`）；改工作台/成片中文文案加 `fonts:build` 与 `fonts:check`。
2. **构建离线合集与单课 HTML**：
   - 运行 `corepack pnpm build:deliverables`（或变阻器一键质检 `corepack pnpm verify:lesson:rheostat`），旧版自动归档至 `_external/versions/<专题>/<动画名>/`。
   - 改名或增删单课须同步 `tests/e2e/offline-file.spec.ts` 与 `deliverables/README.md`，并跑通 `corepack pnpm test:e2e`。
3. **Playwright 断网实机 + 超近景 + 关键转折段动态抽帧验收（不可跳过）**：
   - 以 `file:///` 断网拦截外部请求打开合集与目标 `<动画名>.html`，至少抓取 **3 组典型工况**（3D 复杂单课抓全模式总览 + **关键部件/角色超近景特写**）以及**动态过程抽帧序列**（如换向过死区瞬间、拐点过渡帧、滑片拖拽前后热态变化），并用 `read_file` 肉眼逐帧核验：**零报错、零外网请求、零滚动条、公共标签切换 0 px 跳动、画布拖动 0 字符误选、无头盔压眼/穿模/断头引线、运动过渡自然无硬跳、60fps 无卡顿、后排字号清晰**。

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

遇到数值仿真、粒子碰撞、3D rAF 卡顿、Blender 坐标映射、角色贴地运动学或大屏教学视觉问题时，按需阅读以下模块化参考（Progressive Disclosure）：
- [物理与视觉经验教训清单](./references/physics-pitfalls.md)：高频仿真、渲染与运动学红线；
- [教学分镜前置卡](./references/pedagogical-shot-brief.md)：新课开工前 5 分钟锁定的立项模板（配合 `corepack pnpm scaffold:scene` 一键生成骨架）；
- [分学科科学求解基准与 PhET 迷思对照库](./references/subject-solvers-and-misconceptions.md)：三层模型声明与电/光/力/热高频迷思及求解基准；
- [视觉阶梯、镜头节奏与真实动作手感规范](./references/visual-ladder-and-motion.md)：5 阶 Visual Ladder、缓动/二阶阻尼手感与视觉自检闭环；
- 涉及 Blender 4.x+ 参数化建模、通用实验室资产库或电影级离线渲染时，协同加载仓内技能 `.agents/skills/blender-physics-studio/SKILL.md`。

---

## Step 1｜立项前 5 步定型：交付形态、物理本质与确定性选型（开工前必做，ADR-049）

本项目**明确排除生成式 AI 视频（如 Flow / Veo 等）**，专注于确定性、可编程、可验收的物理动画架构。开工写代码或建模型前，必须按序锁定以下 5 项：

1. **先定交付形态（Output Mode）**：明确本课属于 `A. 课堂交互单课`（16:9 零 CDN 离线单 HTML）、`B. 确定性分镜成片`（逐帧渲染 MP4）还是 `C. 同源双轨`（优先：同一物理真源 + Web 渲染引擎同时承载交互与逐帧导出），避免后期跨形态返工。
2. **列“参数 ↔ 物理机理载体”映射表**：每个提供给用户调节的物理参数必须在画面中有肉眼可见的专属物理机理载体（例如：电阻 $R \leftrightarrow$ 截面积 $D \propto 1/\sqrt{R}$ 或变阻器有效绕线匝数；电热功率 $P = I^2 R \leftrightarrow$ 晶格伪彩色热度编码与振动；串联电路阻值 $\leftrightarrow$ 灯泡起辉与亮度）。禁止出现“改滑块却看不到物理机制变化”的假参数。
3. **按空间维度选定确定性引擎与旧版保真红线（能用 2D 讲透不硬上 3D）**：
   - 平面光路（凸透镜）、受力/力学运动学、电路原理与实验数据曲线联动优先用 **`SVG / Canvas 2D` + 确定性解析方程**（慎用通用刚体物理引擎以防临界点抖动漂移）；
   - 200–300 图元的微观粒子/2D 实物电路优先用 `Canvas 2D`（复用 `src/render/circuit2d/components.ts`），绘制轻量、易于控制目标设备帧时间；千级以上粒子/波动场再用 `Three.js InstancedMesh + GLSL/TSL Shader`；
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

1. **确定性双 API、数值方法与时间推进验证（`src/domain/dynamics.ts`）**：使用 seeded PRNG（如 `mulberry32`，禁止 `Math.random()`），按模型特点选择解析解或合适的数值积分（转动/振子可选 RK4 `stepRK4Pair` 或辛欧拉，弛豫可用 `stepFirstOrderRelaxation` / `stepThermalRelaxation`）；高倍率实时交互须用 `scaleFrameDelta` **先对真实帧间隔做异常停顿截断、再乘倍速并分小步积分**（严禁对倍速后的 `scaledDt` 二次 `0.05 s` 截断导致低帧率倍速失效），固定步长累加与插值用于提高可复现性与显示连续性（不自动等价于物理准确，仍须通过步长与事件验证）。同时区分两类驱动：**成片/工作台轨**提供纯函数 `evaluate(t)`；**独立单课交互轨**须延续当前状态与惯性（如 `create*SimState` / `step*SimState` / `snapshot*SimState`）。
2. **物理方程与视觉映射分层（半涌现混合模型 + 内部一致性）**：先在声明适用范围内按物理公式求解（同一模型的电流、安培力与电磁力矩必须由单一带符号公式派生；全模式共享统一轴承摩擦参数，避免切模式偷删摩擦）；只在最终渲染输出层做有界单调映射（如色带 `[0, 1]`、防穿模最大振幅、定性亮度截断），不把示意粒子的归一化能量指标或经验亮度截断写成真实标定物理定律。
3. **强制过一遍防踩坑红线**（详见 [physics-pitfalls.md](./references/physics-pitfalls.md)）：
   - 变频率振动**只累加相角** `phase += omega * dt`，严禁 `sin(t * omega(t))`；
   - 受单向场加速的粒子**严禁径向等比限速**（会压死垂直速度分量退化成直线）；
   - 2D 散射晶格用几何倾角/密排消除贯通走廊，**拒绝空气中幽灵随机转向**。

---

## Step 3｜高性能零重渲染画布、3D 建模规范与色彩分层（`src/design/` + `src/render/` + `tools/blender/`）

1. **设计令牌单一真源与复用库**：
   - 新增色值与色带函数放入 `src/design/tokens.ts`（6 位 hex，补 `tokens.test.ts`）；Canvas 物理量符号统一经 `canvasMathFont()` 以数学衬线斜体（标量）或粗斜体（矢量）绘制，并与无衬线中文测宽混排，消灭无衬线竖杠 `I`；
   - 2D 实物电学元件（电池盒、铜刀闸开关、物理色温小灯泡、黄铜端子）统一复用 `src/render/circuit2d/components.ts`，避免跨课重复手绘。
2. **独立 `rAF` 闭环、后台休眠与真实像素预算控制（ADR-050）**：
   - 高频动画循环、骨骼步态、SVG 标注投影、滑片 3D 拖拽留在原生 `rAF` 与 DOM `ref` 中，避免高频物理更新牵动大范围 React 重渲染与热循环中不必要的对象分配；
   - 所有 2D/2.5D/3D 独立单课统一复用 `src/render/qualityGovernor.ts` 的 `computeCappedPixelRatio`（严格按档位 `maxPixelHeight` 封顶实际绘制尺寸，不设会击穿预算的固定 DPR 下限）与 `bindPageVisibilityPause`；3D 降档计时须包含真实帧间墙钟间隔而非仅测 `renderer.render()` CPU 耗时，性能表现按目标设备实测声明；
   - 凡结合 `OrbitControls` 按需渲染的 3D 场景，**使用 `src/render/frameScheduler.ts`（`createSafeFrameLoop`）的 `inTick` 防重入锁**，防止不受控重复调度。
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
- **大字号、教室一体机触控与极简克制红线**：单屏主读数 ≥ `36 px` 粗体、四格核心读数 ≥ `26 px` 粗体、3D 标注 ≥ `22 px` 粗体；控制栏字号统一采用响应式 `clamp(...)`，并在 `1920×1080` 与 `1280×720` 下保持独立 `.html` 与 `index.html` 嵌入页一致；一体机触控容错底线：**按钮 `min-height ≥ 38–42 px` + `touch-action: manipulation`、所有滑条宽轨 + `24×24 px` 拇指 + `touch-action: pan-x`、勾选框 `18×18 px` 整行热区、3D/2D 拖拽画布 `touch-action: none`**；**宁少勿多**——无真实声学教学需求不加喇叭/音效按钮，支持鼠标自由旋转的 3D 画布不加冗余“视角”切换，去掉装饰性 Emoji 与重复提示词，空间完全让给物理主体；
- **开源友好双层署名、行业标准元数据与抗抹取证规范（ADR-051 / ADR-054 硬红线，严格遵循 CC 4.0 第 2(a)(5)(B) 条非限制性原则）**：严禁破坏开源可读性、教学科学性或离线可复现性的混淆锁死、反调试、DRM 或删水印自毁逻辑；所有作者/版权/许可与取证参数统一从 **`src/design/attribution.json`**（单一真源）读取，采用**“物理原生双通道 + 2D 主体融合贴图 + 全量频域盲水印（私钥分离）+ 机器可读标准元数据 + 发布溯源存证”**全链路方案：
  1. **3D 教具**：经 `corepack pnpm nameplates:build`（`tools/models/render-nameplates.py`）生成受版本控制的 `assets/nameplates/` Albedo（含 8×8 DCT 频域盲水印与 UTF-8 PNG `iTXt` 版权头，发布机支持通过 `PVL_WATERMARK_SEED` 注入私有取证种子）与配对 glTF 2.0 ORM 双通道激光蚀刻贴图（`G=Roughness, B=Metallic, Non-Color`），直接融入默认视角无遮挡的必需主体 PBR 材质（缺失源图必须 fail-closed）；导出 GLB 时同步写入 `asset.copyright` 与 **Khronos 官方 `KHR_xmp_json_ld`**（`tools/blender/gltf_xmp_helper.py` / `corepack pnpm models:xmp`），并纳入 `validate:model:*` 强校验；
  2. **2D 视图**：严禁明文 `ctx.fillText`，亦**严禁仅做孤立可选的透明小 PNG 悬浮叠加**（防止在单文件 HTML 中搜单段 Base64 一键无损抹除）；统一在 `render-nameplates.py` 预烘焙与必需物理/框架结构融为一体的全幅大尺寸 RGB 贴图（同步嵌入 8×8 DCT 盲水印），直接作为导体壁/中央分隔主梁等本体几何绘制且居中落位（抗文本替换、删图与录屏边缘裁剪）；
  3. **外挂角标、机器可读合规与在先存证**：右下角保留统一响应字号（`clamp(13px, 0.95vw, 17px)` + 轻量半透明底衬）的作者角标；构建期注入 `<title>`、`<meta name="author|copyright|license">`、**CC 4.0 TASL `schema.org` JSON-LD**、精简 SPDX `<script>` 版权头与 `#pvl-license-bundle`（零外链），合集 `许可与校验/` 随包写入官方完整 `CC-BY-NC-SA-4.0.txt` 与含全量源码输入的 `BUILD_SHA256.json`；仓库根维持 FSFE REUSE 3.2+（`REUSE.toml` + `LICENSES/`），里程碑发布经 `.github/workflows/release-provenance.yml` 自动签发 **Sigstore Artifact Attestation + RFC 3161 可信时间戳**（`corepack pnpm provenance:timestamp`）；
- **固定导航位与全链路防误选拖动**：顶部公共模式标签须固定左对齐、模式专属工具与最右侧常驻按钮（如 `原理说明`）固定右对齐，确保切换任意模式公共标签 **0 px 位移**；合集目录壳、单课根容器与 Canvas 必须默认全链路 `user-select: none`、拦截 `dragstart` 并在画布 `pointerdown` 时清除选区（仅搜索框与说明弹窗正文保留 `user-select: text`），彻底杜绝“鼠标拖动变拖选网页文字”；
- **构图、观察辅助与关键态步进**：初始默认正中摆正视角；点击部件标签执行原地高亮脉冲，不强行放大或拉偏相机；3D 标牌与辅助线一律 `depthTest: true` 防 X-Ray 穿帮，需透视内部结构时提供可开关的 **`半透明`** 按钮；含临界/平衡态的周期动画提供**关键位置磁吸的 `步退 / 步进`**（如 `snapStepMotorAngle` 必落平衡位置与最大力矩位）；外接箭头内收安全区；凡展示滑片 `P` 的 3D/2D 页面均支持鼠标直接拖动滑片；
- 舞台锁定 `16:9` 且视口零垂直滚动条，下方仅保留单行紧凑控制栏（含倍速与核心参数）；
- **就近关键提示 + 按需科学说明弹窗（ADR-047 补全 ADR-045）**：影响当前画面解读的关键边界（如“颜色表示电热功率，非真实温度”“路径向导速度不表示电流”“人工换接的自动示意”）在主画面角落以高对比低干扰单行微注（`.stage-boundary-hint`）就近提示；完整模型假设与边界收进按需打开的 `LessonNotesModal`（复用 `src/ui/PhysMath.tsx`，遵循 GB/T 3100–3102：标量斜体、矢量粗斜体、单位与说明性下标正体、变量下标斜体），严格通过 `docs/03` “三不混”审校。

---

## Step 5｜面向失败模式的物理、不变量与回归单测（`src/**/*.test.ts`）

按场景具体失败模式编写验证，而不机械堆砌同类测试：
1. **核心物理规律与一致性断言**：零输入基准、控制变量倍率关系、带符号电流/安培力/力矩单源一致、统一摩擦起动与反转扫描、跨视图（3D/2D）供电拓扑与几何/读数连续同步。
2. **操作历史不变量与跨帧率时间测试**：验证反复暂停/调参/同步 50 次不累积状态漂移（如固定晶格邻接不变）、验证 60/30/20 FPS 下高倍率累计推进时间一致、按需跑长时稳定回归防止数值退化。
3. **3D 运动学、连续性与调度单测**：验证螺旋绕向、鞋底贴地、全接法在 `0% / 3% / 50% / 100%` 连续无跳变，以及 `createSafeFrameLoop` 防重入与 `computeCappedPixelRatio` 在 4K `2160 px` 视口严守像素预算。

---

## Step 6｜全量门禁、瘦身打包与近景实机截图验收

1. **静态、模型与单元门禁**：
   - `corepack pnpm typecheck`、`corepack pnpm lint`、`corepack pnpm test`、`corepack pnpm deadcode`
   - 3D 场景必跑专项结构校验（如 `corepack pnpm validate:model:v3` / `validate:model:dc-motor` / `validate:lab-library`）与 `corepack pnpm verify:watermark`；改工作台/成片中文文案加 `fonts:build` 与 `fonts:check`。
2. **构建离线合集与单课 HTML**：
   - 运行 `corepack pnpm build:deliverables`（或变阻器一键质检 `corepack pnpm verify:lesson:rheostat`），旧版自动归档至 `_external/versions/<专题>/<动画名>/`。
   - 改名或增删单课须同步 `tests/e2e/offline-file.spec.ts`、`tools/media/verify-attribution.mjs` 与 `deliverables/README.md`，并跑通 `corepack pnpm test:e2e` 与 `corepack pnpm verify:attribution`。
3. **Playwright 断网实机 + 超近景 + 关键转折段动态抽帧验收（不可跳过）**：
   - 以 `file:///` 断网拦截外部请求打开合集与目标 `<动画名>.html`，至少抓取 **3 组典型工况**（3D 复杂单课抓全模式总览 + **关键部件/角色超近景特写**）以及**动态过程抽帧序列**（如换向过死区瞬间、拐点过渡帧、滑片拖拽前后热态变化），并**必做隐藏右下角 DOM 角标后的 1080p 默认视角与各主模式截图核验**，用 `read_file` 肉眼逐帧确认：**零报错、零外网请求、零滚动条、公共标签切换 0 px 跳动、画布拖动 0 字符误选、隐藏 DOM 角标后主画面原生署名仍清晰可读且不遮挡物理信息、无头盔压眼/穿模/断头引线、运动过渡自然无硬跳、在目标设备与分辨率下帧时间符合性能预算（按实测口径声明）、后排字号清晰**。

# 视觉阶梯、镜头节奏与真实动作手感规范

本参考文档吸收 **Bartosz Ciechanowski (`ciechanow.ski`)**、**3Blue1Brown (Manim)**、**Branch Education / Lesics / Animagraffs**、**Motion Canvas** 与 **Fabio Crameri / Okabe-Ito 科视化色彩标准** 的视觉叙事与程序化动作设计原则，统一规范本仓的 2D/3D 动画画面语言与镜头节拍。

---

## 一、五阶“视觉阶梯”（Visual Ladder）分镜结构

以下是本仓借鉴社区作品形成的表达顺序，按单课需要选用，不是每课必须执行的固定时间轴。当前主交付为单轨交互 HTML（ADR-057），每次视图切换优先承担一个核心解释任务：

| 阶段 | 目的 | 画面执行手法 |
| :--- | :--- | :--- |
| **1. 实物锚点（Full Context）** | 用真实物理教具建立空间与材料认知 | 默认正中棚拍视角，完整微倒角与真实 PBR 材质，零文字堆砌 |
| **2. 剖切揭示（Cutaway / Half-Transparency）** | 暴露内部关键结构（线圈、铁芯、光轴、晶格） | 采用平滑半透明外壳或沿物理对称面剖切，绝不破坏真实拓扑关系 |
| **3. 降噪分层（Opacity Layering）** | 将学生视线锁定在当前因果链上 | 可降低非焦点支架亮度或透明度；`15%–40%` 仅为调参起点，须确认结构参照、对比度和透明排序仍清楚 |
| **4. 隐形物理量叠加（Invisible Made Visible）** | 把力、场、电流、光路、热功率精准挂到实体上 | 矢量箭头、场线、光路与实体坐标严格同源，配合同色公式映射 |
| **5. 认知停顿（Wait / Breathing Room）** | 留出观察、预测和讨论时间 | 借鉴 Manim `wait()` 的节拍意识；自动过渡的 `0.6–1.2 s` 可作试调起点，交互课允许教师暂停或按步推进，不将此区间宣称为普遍学习规律 |

---

## 二、真实自然的动作与交互手感

1. **先确定动作来源**：
   - **物理运动**（转子、摆、碰撞、热响应）：由声明的方程、初态、约束和参数驱动；不能把转角等输出套缓动后仍冒充该模型结果。
   - **演示操作**（拖滑片、转旋钮、拆装）：轨迹可编排，但须符合机构约束；直接操纵时避免跟手延迟，并区分用户设定值和实际状态。
   - **观看与界面过渡**（相机、面板、高亮）：按现有调用入口选择显式缓动或二阶阻尼；旧媒体轨的 easing 模块已随 ADR-057 归档，不在现行源码中，不能继续引用。转场是否硬切按认知连续性决定。
2. **二阶阻尼作为交互过渡工具**：
   - `src/domain/dynamics.ts` 的 `createSecondOrderVec3` / `stepSecondOrderVec3` 可用于机位等过渡。配置字段是 `f`、`zeta`、`r`；相机可从 `f = 1.8–2.4 Hz, zeta = 1, r = 0` 试调。临界阻尼是减少过冲的选择，实际离散响应仍须检查。
   - 欠阻尼回弹可用于合适的视觉反馈；`f = 3.2–4.0 Hz, zeta = 0.72, r = 0.5` 只是风格起点。没有机构参数或测量依据时，不称其为真实刀闸/按键动力学，更不能改变物理接通时刻来配合视觉回弹。
3. **物理响应与演示近似分别声明**：
   - `RheostatQuad2D.tsx` 用 `stepThermalRelaxation` 表达非对称亮暗响应（升温 `75 ms` / 余晖 `145 ms`）；这些是未按特定灯泡标定的演示时间常数，不是钨丝普遍物性，也不等价于完整热平衡模型。
   - 电动机启停与反转应由转动惯量、驱动和阻力矩推进；理想约束、碰撞或开关事件允许状态导数不连续，不能以“自然”之名抹平真实事件。
   - 路径向导按几何弧长推进，速度是否恒定按其教学编码声明；波前须按介质与传播模型推进，不能把示意路径速度当作电子漂移或真实信号传播速度。
4. **等物理时长检验与按需渲染**：
   - 复用现有 `scaleFrameDelta`、固定步长累加与积分原语，并用等物理时长检验 20/30/60/120 FPS 的误差；函数存在不代表所有场景已实现跨帧率一致。截断长帧会丢弃部分墙钟时间，应说明后台恢复与演示时间的策略。
   - 无持续物理变化、无输入且过渡已收敛时按需渲染/休眠；持续运动时正常推进。实际温度、帧率和触控手感需目标教室设备测量，不能由休眠策略直接保证。

---

## 三、科学可视化色彩、跨尺度转场与按需渲染技术

1. **感知均匀与色觉障碍（CVD）安全色板（`src/design/tokens.ts`）**：
   - 单向热功率/标量强弱：复用 `heatIonRgb()`，检查实际输出亮度随编码量的关系；OKLab 插值本身不自动保证所有显示条件下的单调可辨性；
   - **有符号对称物理场**（正负电荷、电势高低、温差 $\Delta T$、受力/力矩正负偏向）：复用本仓 `divergingFieldRgb(signedValue)`（`[-1, 1]`，受 Fabio Crameri `vik` 启发的锚点与 OKLab 插值），不把当前实现等同于原版完整色表或已完成用户可辨识验证；
   - **多物理矢量叠加**（新课题的力/场/速度/电流分类）：优先选用 **Okabe-Ito** 离散色板 `OKABE_ITO_VECTORS`，并坚持“颜色非唯一编码”（同步配符号/线型/箭头形态）。
2. **跨尺度转场语法（Branch Education / Animagraffs）**：
   - 当镜头需要从宏观实验室器材切入微观晶格/电子或内部剖切时，采用“**固定锚点推近 → 外壳线性透明化（保持轮廓参照）→ 微观层渐入**”的连续过渡，严禁无空间参照的硬切跳景。
3. **TSL / GPU 计算按真实需求评估**：
   - 当前 `ThreeSceneHost.ts` 创建的是 `WebGLRenderer`。包内存在 `three/tsl` 不代表当前渲染器可以直接消费其节点材质，也不证明 WebGPU/WebGL2 的跨后端兼容、离线打包与性能；波动、场流或大规模粒子出现实测瓶颈时，再用最小样例验证后端支持、回退与目标设备成本后决定。着色器不得另建矛盾的物理真源。
   - ADR-057 已归档独立电影轨。当前回归使用同源浏览器画面、临界状态与动态抽帧；像素或感知差异只作定位辅助，不能替代肉眼教学清晰度检查，也不因此引入 Cycles / FLIP 产线。

---

## 四、Deliver-and-Verify 视觉自检闭环与 3D 棚拍质感要点

每完成一个新镜头或单课视觉改动，不靠脑补，必须走最短视觉闭环：
1. **单帧四态快检**：抓取首帧、临界点帧、极值帧与高风险局部超近景（接点/刻度/铭牌/遮挡面/斜视角端面）；
2. **动态转折抽帧**：对换向、折射临界、滑片起止等转折窗口做连续 3–5 帧抽帧核对无穿模、无漂浮、无跳变；
3. **教学清晰度终检**：确认后排可读字号、颜色非唯一编码、关键边界角标清晰不挡核心物理主体；
4. **3D 棚拍质感与教学外观经验（2026-12-23 沉淀）**：
   - **烤漆与金属微表面**：烤漆实验室教具（磁体、铸铁底座、电表壳体）优先使用 `MeshPhysicalMaterial` + `clearcoat`（`0.75–0.88`，`clearcoatRoughness: 0.12–0.18`）并复用 `studioLookDev.ts` 的 `createLabMicroSurfaceMaps()`；严禁在烤漆大平面叠加高振幅低频噪声，避免产生“水渍/云雾斑块”；
   - **三点布光拉开体块**：压低 `AmbientLight`（`0.12–0.18`）与正面平补光，以偏侧暖主光 + 强冷色轮廓光（Rim Light）拉出倒角棱边与明暗体块层次；
   - **天体/球体场景与影棚 IBL 隔离**：地球/行星类场景须压低 `scene.environmentIntensity`（如 `× 0.4`），由定向太阳主光驱动昼夜晨昏过渡、海洋高光与向阳侧加权大气散射，防止影棚 HDRI 把暗面照平；
   - **悬空教具禁加浮空黑影**：无可见实验台/地面的悬空展示场景（如自由悬浮的磁体、天体、空间场线），**严禁**放置 `createSoftShadowFloor` 或烘焙接触阴影贴图平面，避免空中出现突兀的“悬浮黑块”；此类场景应将 `renderer.shadowMap.enabled` 与 `keyLight.castShadow` 设为 `false`，仅在确有桌面/底座支撑参照的接地教具上启用阴影面；
   - **教学外观契约优先于工业写实惯性**：如初中教学蹄形磁体两极端面须与极性同色（红/蓝烤漆而非裸钢），斜视角复核须专门核查端面与背面。

---

## 五、界面动效时长与 reduced-motion

1. **只减弱非必要的界面/相机过渡**：系统要求减弱动效时，关闭的是界面动画与相机弹簧过渡；被演示的物理运动本身不变——它是教学内容，仍由物理模型驱动（见第二节）。
2. **当前实现（2026-12-14）**：`src/runtime/reducedMotion.ts` 的 `prefersReducedMotion()` 读取 `matchMedia('(prefers-reduced-motion: reduce)')`，无 `window`/`matchMedia` 时返回 false；`src/styles.css` 含 `@media (prefers-reduced-motion: reduce) { .lesson-page { animation: none; } }`。电动机课“复位”与变阻器课视角复位在减弱动效时**直接吸附到默认视角**，不再走弹簧过渡。
3. **界面过渡时长规范**：现存唯一界面过渡是 `.lesson-page` 的 `260ms ease-out`；今后新增界面过渡从 `50/100/150/200/250/400ms` 档取值；同一时长出现 ≥2 处使用时才提升为 CSS 变量，当前不新增令牌。物理运动不套用缓动。
4. **公开规范页取值参考（2026-12-14 核对可达）**：[Atlassian Design: Motion](https://atlassian.design/foundations/motion) 所述时长 50–700ms，以 150/100/200/250ms 为主；[Fluent 2: Motion](https://fluent2.microsoft.design/motion) 指出时长取决于元素大小与位移距离，linear 即恒速；[Adobe Spectrum: Motion](https://spectrum.adobe.com/page/motion/) 含 reduced-motion 条款。
5. **规格单源 + 取值来源标注**：借鉴 `joonsp/threejs-skills` 的 `science-visualiser` 技能（MIT，2026-12-14 核实）：“Physics drives the animation; nothing is hand-keyed.” 与 “One spec file is the source of truth”（`specs/<device>.json` 含取值、provenance、零件、几何）。动效取值与出处写进可核对的单源，不散落硬编码。
6. **PhET think-aloud 访谈**：[PhET 研究页](https://phet.colorado.edu/en/research)原文：“think-aloud style interviews with individual students are done with each simulation”，同页另有 “real equipment” 与 “hands-on labs that simulations do not address” 字样。仅陈述页面做法，不据此外推学习效果结论。

---

## 六、Mayer 多媒体学习十二原则对照清单（2026-12-16 增补）

按 Richard E. Mayer 认知多媒体学习理论（CTML，[2002 原文](https://www.jsu.edu/online/faculty/MULTIMEDIA%20LEARNING%20by%20Richard%20E.%20Mayer.pdf)；近期综述见 [Mayer 2021 教学视频设计原则](https://www.sciencedirect.com/science/article/abs/pii/S2211368121000231) 与 [Springer 2024 综述](https://link.springer.com/article/10.1007/s10648-023-09842-1)）逐条对照本仓既有实践，形成分镜与单课定稿自检清单。研究结论来自实验室与课堂文献，本清单是本仓的应用约定，不宣称对每一课自动成立。

**A. 降低外在负荷（删减与组织）**
1. **一致性（Coherence）**：画面只保留服务“本镜头要观众看懂什么”的元素，装饰性动效与无关故事默认为零（对齐 docs/03“动画叙事策略”与第一节第 5 阶认知停顿）；
2. **信号化（Signaling）**：当前因果链用降噪分层、矢量箭头与同色公式映射锁定视线（第一节第 3–4 阶），颜色保持非唯一编码；
3. **冗余（Redundancy）**：画面文字与旁白不逐字重复——文字只放必须精确复用的量与结论，解释交给语音或按需弹窗（tools/video 旁白线同理）；
4. **空间邻近（Spatial Contiguity）**：读数/标注与被指对象就近布局，关键边界就近提示（对齐 docs/03 字号底线与“影响解读的关键边界就近提示”原则）；
5. **时间邻近（Temporal Contiguity）**：旁白/字幕与对应画面状态同步出现，不先讲完全部再演示（player V3 `stateEvents` / `revealRatio` 即此机制的既有实现）。

**B. 管理必要负荷（适配认知容量）**
6. **分段（Segmenting）**：一个镜头一个核心解释任务；步进讲解用 `==关键词==` 卡片逐条显现，交互动画允许暂停按步推进（第一节第 5 阶）；
7. **预训练（Pretraining）**：结构与部件认知先于动态过程（如变阻器模式序列“结构/组装”在前、电流路径在后）；
8. **模态（Modality）**：解释优先“语音 + 动画”通道，长句不上画面，文字作为兜底与精确复用通道。

**C. 促进生成加工（深化理解）**
9. **个性化（Personalization）**：旁白用对话式短句而非书面语（tools/video 旁白文案口径）；
10. **声音（Voice）**：标准、清晰、语速适中的统一人声（TTS `Leda` / `Xiaoxiao` 选型既有），不追求夸张表演腔；
11. **图像（Image）**：镜头主体保持器材与物理过程本体，不引入与内容无关的卡通形象；
12. **具身（Embodiment）**：优先让学生“动手”——画布直接操纵、临界点磁吸、POE 先猜后揭晓（见 [subject-solvers-and-misconceptions.md](./subject-solvers-and-misconceptions.md) 第二节第 5 条）。

**自检用法**：新镜头/新单课定稿前过一遍 12 条；有违反时改分镜，或写明保留理由（如预训练与直观性冲突时的取舍），不设自动门禁。

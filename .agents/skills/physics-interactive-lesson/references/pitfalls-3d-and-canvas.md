# 3D 渲染、Blender 几何与 2D Canvas 性能红线（PhysicsVizLab 沉淀）

本文件从原 `physics-pitfalls.md` 拆出，专注 **Three.js / WebGL、Blender 坐标与拓扑、3D 角色运动学、2D Canvas 性能与录制管线**。涉及物理内核与求解器请读 [pitfalls-simulation.md](./pitfalls-simulation.md)；涉及排版、配色、离线打包与署名许可请读 [pitfalls-ui-and-delivery.md](./pitfalls-ui-and-delivery.md)。

---

## 一、3D 渲染调度、Blender 同步与运动学红线

### 1. 3D 按需渲染中 `OrbitControls.update()` 触发 $2^N$ 指数级 rAF 分裂风暴
- **复现现象**：3D 场景拖动旋转视角时画面不跟手直至卡死（实测 10 次拖动暴走 480,541 次 Draw Call、单帧 516 ms）。
- **根因**：`tick()` 入口清零 `rafId = 0`，随后 `controls.update()` 同步触发 `'change'` 排入第 1 个 rAF，函数末尾未守卫又排入第 2 个 rAF，导致回调以 $2^N$ 爆炸；叠加每帧 React `setState` 与 `pointermove` 中 `getBoundingClientRect()` 强制重排。
- **标准解法**：
  1. 统一使用 `src/render/frameScheduler.ts`（`createSafeFrameLoop`）：`tick()` 期间置 `inTick = true`，重入仅置脏标记，末尾经唯一入口调度最多 1 个 rAF；
  2. 3D 标注 SVG 与浮动提示用 DOM `ref` 直接改属性，**0 次每帧 React 重渲染**；
  3. 缓存 `canvasRect`，对可拖 3D 部件挂 12 三角形隐形拾取代理盒替代全高模 Raycast。

### 2. Blender（Z-up）与 Three.js（Y-up）坐标/绕向不同源导致红黑线错位与引线断头
- **标准解法**：
  1. 统一以 `source.json` 为几何参数真源，Blender 导出与 Three.js `v3HelixSample()` 严格数学同构（每圈 ≥ 36 段圆滑绕线，端卡环外移并用平滑外圆弧衔接接线柱与线圈首尾）；
  2. 高亮红线预构建单根全长 `TubeGeometry` + 端子圆弧，运行期用 `O(1)` `geometry.setDrawRange()` 控制区间，绝不在渲染帧里销毁重建几何体。

### 3. 3D 寻径角色按固定时间百分比切片 + 中心半径算弧长，导致滑步、膝盖反曲与悬空
- **标准解法**：
  1. 建立按**真实外表面 3D 弧长 / 物理线速度**积分的分段调度器，步态相位严格由累计 3D 弧长驱动（螺旋弧长用外表面半径 `R + r_wire` 而非中心半径 `R`）；
  2. 正向运动学保证膝盖角恒为正（向后自然折叠），并通过 `computeLegSoleMinY(hipA, kneeA)` 实时抬降骨架使支撑脚鞋底贴合 `local Y = 0`；
  3. 3D 表面法向姿态用 `Matrix4.makeBasis(right, realUp, fwd)` 令脚踩外表面、头朝外法线。

### 4. 缺少超近景特写验收导致角色细节与构图穿帮
- **标准解法**：
  1. 3D 角色安全帽抬高并微后仰以 100% 露出眼睛眉毛，补齐球形关节与圆润鞋型；
  2. 初始视角严格左右对称摆正，点击结构部件标签做**原地高亮脉冲**而非乱拉相机，外接箭头内收至安全视觉区（`t ≈ 0.24`）；
  3. 每次建模/视觉修改必须加拍**角色正面与关键部件超近景特写**并用 `read_file` 目视复查。

### 5. 路径拐点 $90^\circ$ 瞬跳、非弧长参数化滑步与帧率相关镜头 `lerp`
- **标准解法**：
  1. 曲线绕障段使用 **48 采样累积弧长 LUT 重参数化**（保证全程线速度严格恒等于目标物理速度）；
  2. 分段交界窗口做 $C^1$ `smoothstep` 切向/法向/步态速比融合，渲染层叠四元数 `slerp`；
  3. 机位过渡统一改用 `src/domain/dynamics.ts` 的 **t3ssel8r 二阶动力学（`createSecondOrderVec3` / `stepSecondOrderVec3`）**，按真实 `dt` 推进。

### 6. 3D 标牌全开 `depthTest: false` 导致 X-Ray 幽灵穿帮 + 高速电流珠引发频闪
- **标准解法**：
  1. 3D 标牌与辅助线一律保持 `depthTest: true` 尊重真实遮挡，将左右矢量标牌向中央开放气隙并适度 `+Z` 前移避让凹面/立柱，另提供一键 **`半透明`** 透视按钮；
  2. 电流流动指示改用**低速发光方向锥 + 单调相位累加**，速度滑条默认放慢（如 `0.35×`），并配 **`步退 / 步进` 关键位置磁吸**（如 `snapStepMotorAngle` 必落 $0^\circ / \pm 180^\circ / \pm 90^\circ$）。

### 7. 3D 柔性导线凭感觉手调控制点导致死角穿模，或硬截断采样点产生折角
- **标准解法**：
  1. **只推样条控制点，绝不硬截断渲染顶点**：检测到障碍逼近时仅迭代外推内部控制点，保持曲线 $C^\infty$ 顺滑；
  2. 复用 `src/render/clearance3d.ts`（`minClearanceToObstacles3D` + `minPolylineBendCos`）与刚体障碍同源声明，将“全行程净空 `> 0` 且相邻段余弦 `> 0.92`”写入 Vitest 单测。

### 8. 平滑着色管状网格封平端盖后未拆边，导致对接段出现色差与明暗断层
- **标准解法**：凡平滑着色管状/圆柱件带有平端盖或需与其他段无缝对接，建完端盖后必须立即对端盖边界执行 `bmesh.ops.split_edges`，阻止端盖法线渗入柱面，并在锥度过渡前加一圈等径保护环。

---

## 二、2D Canvas 与 React 生命周期性能红线

1. **禁止在含时间/滑块依赖的 `useEffect` 内创建 `ResizeObserver` 或局部变量缓存尺寸**：
   - 尺寸缓存放 `useRef`，`ResizeObserver` 挂在空依赖 `useEffect([], [])`，绘图 `useEffect` 只做增量重绘；2D 线圈/格栅等重复渐变提出循环外一次创建。
2. **持久热弛豫 / 阻尼 `rAF` 必须与滑块 React 重渲染生命周期解耦**：
   - 热弛豫 rAF 与 `visibilitychange` 绑定在挂载期单次 `useEffect`，参数变动只写 `ref` 并唤醒运行中的循环，避免拖动时反复 `cancelAnimationFrame` 冻结亮度。
3. **2D 实物电路接法顺序不当与贝塞尔走线引发导线交叉、穿元件**：
   - 无教学必要区分极性/上下顺序的等效对比接法，优先按元件左右方位对齐端子顺序（如 `A - C`、`B - D`、`B - A`、`D - C`）从拓扑上消除外导线交叉；
   - 外导线沿支架外侧/读数卡下方专用安全通道绕入，坚持“先画外导线 → 再画物理元件与本体 → 最后画读数卡片”绘制层级。
4. **2D 物理画布的顶部走廊标尺与光路安全裁切**：
   - 顶部留白走廊（全量程零重叠）可放同源色带的**绝对物理量标尺**（严禁单帧归一化）；几何光路与光束锥显式 `ctx.clip()` 止于光具座上方，不压刻度尺或角落水印。

---

## 三、3D 通用视觉、核显优化与磁场/天体场景专项红线

1. **3D `high` 档真实软阴影零开销分级复用 & 共享 `envMap` 释放隔离**：
   - 统一复用 `src/render/studioLookDev.ts` 的 `configureStudioKeyShadow`、`createSoftShadowFloor`、`createThreePhysicalMaterial`，配合 `AgXToneMapping` 与双向滞回 `qualityGovernor`（仅 `high` 档启用 `PCFSoftShadowMap`）；
   - `disposeObject` 的 `TEXTURE_SLOTS` 严禁包含 `envMap`（防误毁场景共享 PMREM），同时须覆盖 `clearcoatMap`、`transmissionMap`、`thicknessMap`、`bumpMap` 等物理贴图槽。
2. **全站 3D 统一转台式 `createStudioOrbitControls`（禁 `TrackballControls`）**：
   - 一律复用 `ThreeSceneHost.ts` 的 `createStudioOrbitControls`（锁定世界 `+Y` 轴零滚转、`enablePan: false`、`rotateSpeed: 0.8`、`minPolarAngle: 0.04`、`maxPolarAngle: π - 0.04`），按模型尺寸设 `minDistance / maxDistance`；需要看顶底/两极时配平滑飞入快捷视角按钮。
   - 2D 正视剖面机位必须严格对准几何包围盒中心 `(cx, cy, dist) -> (cx, cy, 0)`。
3. **3D 拖动防卡顿四件套**：
   - ① 3D 投影 2D 标签文本只在参数变化时 `useMemo` 缓存，`rAF` 内仅直接写 DOM `ref` 的 `style.transform = translate3d(...)`（零 React 重渲染、浮标不用 `backdrop-filter: blur`）；
   - ② 静态高频场线/管状网格按显隐分组合批（`BufferGeometry` 合并至个位数 Draw Call）；
   - ③ 静止、暂停且阻尼收敛后 `frameLoop` 返回 `false` 自动休眠，由控制器 `start/change`、拖拽与 props 变更按需唤醒；
   - ④ 所有 3D 可拖部件（滑片/探针）在 `{ capture: true }` 阶段监听，命中立即 `stopPropagation()`；地球贴表拖拽用隐形同心球 `earthDragSphere` 优先射线取正面交点。
4. **探针防穿模安全半径与参考虚线层级**：
   - 地球水平指南针平贴切平面只需 `minR = 1.12`，3D 自由磁针需 `minR >= R_earth + R_probe + margin`（约 `1.36`）；实心磁体非透视态避让实体表面，透视态放开允许进入内部探测 `S → N`；
   - 水平指南针的地理正北 3D 虚线须以转轴圆心严格对称、**放在磁针下方（如 `y = -0.055`）**，并明确教学表述：**中国东部磁偏角偏西源于高阶非偶极场扭曲当地水平场 `B_h`，并非指向固定极点**。
5. **Windows WebGL `THREE.Line` 1px 锁死 & 外部场线统一线宽 + 近镜淡出**：
   - 教学参考轴/虚线力臂统一用 **3D 细圆柱虚线段（`CylinderGeometry`）+ 高对比暖金色（`#fbbf24`）**；
   - 外部磁感线统一用 `TubeGeometry`，管线与粒子着色器必须按视图空间深度 `camDist = -mvPos.z` 做 `smoothstep` 近镜淡出（防贴镜透视放大成粗带），外层 `L` 壳层与默认相机最小安全距离写入单测锁，内部线端点严格小于磁体半长。
6. **Three.js 自定义 `ShaderMaterial` 消费线性顶点色必加色彩空间转换**：
   - 在 `AgXToneMapping + SRGBColorSpace` 宿主下输出线性颜色的自研 `ShaderMaterial`，片元末尾必须显式补全 `#include <tonemapping_fragment>` 与 `#include <colorspace_fragment>`，防线条发暗发虚。
7. **长短差异悬殊的场线方向光点须按物理弧长恒速推进（禁按 `[0, 1]` 参数推进）**：
   - 构建视觉层时预计算每条曲线总弧长 `arcLen`，以 `phaseSpeed = targetWorldSpeed / arcLen` 与 `tailStep = targetTailArcLen / arcLen` 驱动，消除远慢近快/远快近慢的直觉倒置与彗尾失真。
8. **天体离线贴图、工业教具写实 PBR 与希沃核显零 Bloom 策略**：
   - 天体/地球离线化真实 NASA 2K 卫星 WebP 存入 `src/assets/earth/`（含 `albedo`/`normal`/`roughness` 海洋 `~0.56`、陆地 `~0.94`），同步登记 `REUSE.toml` 与 `THIRD_PARTY_NOTICES.md`；
   - 希沃 4K 核显严禁常开全屏 `UnrealBloomPass`，用自定义 GLSL 加法柔光粒子替代；
   - 烤漆教具收敛 `clearcoat ~0.22–0.28` + 微砂纹 + 烘焙 `aoMap`，拉丝金属开 `anisotropy`，非地球场景生成贴合轮廓的程序化接触阴影，数千级铁屑用单个 `THREE.InstancedMesh`（1 draw call）+ seeded PRNG；
   - 初中永磁体教具两极末端端面须绑定对应红 N / 蓝 S 涂装材质，并在 `src/contracts/scene-manifest.test.ts` 解析 GLB JSON chunk 硬锁定两极节点材质名。
9. **浏览器 `MediaRecorder` 码率陷阱与精确 360° 离线 FFmpeg 导出**：
   - Chromium `MediaRecorder` 常忽略高码率目标且易发糊；正式高清/PPT 视频走 Playwright 逐帧 PNG + FFmpeg `pipe:0`（`libx264` BT.709 `yuv420p` `+faststart`），经确定性角度钩子（如 `window.__PVL_SET_ORBIT_ANGLE__(p)`）匀速转满 `360°`。
10. **AgX 色调映射下 3D 教学语义指示物防洗色红线（《通电螺线管与安培定则》沉淀）**：
    - 真实物理教具走 `AgXToneMapping` + PBR；但高饱和**教学语义指示物**（电流箭头、流动电流胶囊、受力/方向标等）若从平面无光材质升级为带 3D 倒角或受光的 `MeshPhysicalMaterial`/`MeshStandardMaterial`，**必须保留 `toneMapped: false` 并收敛 `emissiveIntensity`（≤ 0.36）与 `envMapIntensity`（≤ 0.35）**。
    - 反例：开启高自发光并走 AgX 时，高亮鲜红会被去饱和洗成灰粉色，亮明黄会被洗成接近人手肤色的浅奶油米色导致对比度骤降；迭代外观时严禁擅自删除原代码已有的 `toneMapped: false` 防护。
11. **离线单课多 URL 预设 Playwright 批量截屏防 `#hash` 状态复用**：
    - 基于 `readMergedUrlParams()` 在 React `useState` 初始函数读取参数的离线单课 HTML，在同一 Playwright `page` 中仅切换 `#hash` 不会重新触发组件初始化；批量截屏复核不同教学阶段（如 `#stage=winding` 与 `#stage=single&core=iron`）时，每个预设必须使用独立 `browser.newPage()`（或先导航至 `about:blank`），防止连续截出同一旧画面造成漏检。
12. **Three.js 0.187 `renderTransmissionPass` 双 Pass 透射隔离**：
    - `renderTransmissionPass` 直接渲染 `opaqueObjects`，静态 `camera.layers` 无法把不透明虚拟像体排除出玻璃透射，亦禁改 `transparent: true` 破深度；须拆独立 `imageScene` 在 Pass 2 以 `autoClear = false` 叠加渲染并及时恢复。
13. **WebGL2 GLSL 奇点、蒙皮 `onBeforeCompile` 与线性 Mipmap 纹理**：
    - 分母禁 `sign(D) * max(abs(D), eps)`（`sign(0.0) == 0.0`），统一用 `sideSign = (D < 0.0) ? -1.0 : 1.0`；`smoothstep(edge0, edge1, x)` 严禁 `edge0 >= edge1`（GLSL UB），递减平滑一律写 `1.0 - smoothstep(lo, hi, x)`；
    - `SkinnedMesh` `onBeforeCompile` 在 `#include <skinning_vertex>` 后替换 `#include <project_vertex>`，`DoubleSide` 勿重复翻转 `gl_FrontFacing`；物理强度查找纹理须配 `LinearSRGBColorSpace` + `LinearMipmapLinearFilter` + `textureLod` + `[0, 1]` 越界判零。
14. **GLB 交错缓冲（`InterleavedBufferAttribute`）安全顶点提取**：
    - `@gltf-transform` 导出的 GLB 常为交错缓冲，CPU 读顶点严禁 `new Float32Array(attr.array)`，必须用 `getX/Y/Z(i)` 逐元素解包，裁剪跳过越界三角形时同步紧缩 UV。
15. **光学暗室白屏投影的线性色空间对齐与物像同色红线**：
    - 在线性 `WebGLRenderTarget` + 色调映射宿主下，若未受光白屏基底设到 `0.78+`（sRGB 近 92% 纯白），再叠加亮红/亮黄光斑会被压缩洗白偏色；应将白屏未受光基底控制在光学暗室线性区间（约 `0.28–0.34`，视觉仍为干净珠光白），并按 `c_linear ≈ c_sRGB^2.2` 精确换算投影色（确保物体、实像、虚像 1:1 同色），同时光源纹理发光源半径与 3D 物理光源等大（禁加过宽外晕导致缩小实像笔画反而比原物体更粗）。
16. **细长 3D 标尺反拉伸、透明透镜立体轮廓与动态支架防穿模**：
    - 高长宽比 3D 标尺绘制 `CanvasTexture` 文字前须执行 `ctx.scale(canvasAspect / physicalAspect, 1)` 消除横向拉扁，并在两端预留保护边防端座裁切首尾刻度；
    - 透明玻璃透镜禁在内部画静态 3D 轮廓线（斜视角穿帮），应靠 `ior`、`clearcoat`、`sheen` 与边缘倒角自然呈现厚薄；凹透镜禁在中段套粗黑环遮挡，改用前后外沿细环突出“中间薄、边缘厚”；
    - 支持多高度对齐或燃短的教具支架立杆，须随教具底面高度实时缩放长度与中心位置，杜绝立杆戳穿灯箱。
17. **3D 教具双轴拖拽须做「自动轴向锁死」防斜视角漂移**：
    - 在斜侧 3D 视角下同时无锁更新 X/Y，水平拖动滑块会因投影携带 Y 分量导致元件高度意外漂移；起步超过阈值（约 `0.35 cm`）时按 `|dy| > |dx| * 1.25` 自动锁定纯水平或纯竖直单轴移动，再辅以一键「中心对齐」复位高度。
18. **3D `useEffect` 内初始化顺序防 TDZ（Temporal Dead Zone）白屏**：
    - 任何条件分支（如双联分屏的初始机位 `applyCameraPoseRef`）若内部调用了 `loop.requestFrame()`，严禁在 `const loop = createSafeFrameLoop(...)` 声明前执行，否则默认单窗不触发、切换特殊模式即抛 `Cannot access '...' before initialization`。
19. **光学模拟光路三项科学视觉红线（全程同色、真实交点、有效掠射光束）**：
    - **单条光线全程同色**：同一束光线穿过空气、眼镜、透镜、眼球直至光屏的整个过程只改方向不改颜色（仅未实际到达的虚延长线用同色虚线）；
    - **精确表面交点与统一量纲**：厚透镜 Snell 追迹必须返回真实前球面交点（禁平面近似致边缘光线悬空）；物理坐标与 3D 缩放系数（`VIS_SCALE`）换算须严格量纲一致（防多乘系数致近距入射光反号提前交叉）；
    - **遮挡边缘等效发光点真实光束**：涉及遮挡轮廓成像时，先求光源发光面与透镜孔径共同允许的真实斜率区间 `[mMin, mMax]`，优先画落入区间内的特殊光线，不足时自动补选区间内靠近极限边界与中部的真实非特殊光线，绝不画光源发不出的虚假特殊光线。
20. **Pass 3 顶层锚点分层与离屏小窗纯净过滤**：
    - Pass 2 叠加 `imageScene` 会覆盖 Pass 1 的 `depthTest: false` 锚点；须把顶层锚点抽入独立 `overlayScene` 作为 **Pass 3** 渲染，放大镜/视网膜小窗不渲染 `overlayScene` 与辅助元素；`loupeRt >= 1024×1024`（支持 WebGL2 时优先 `HalfFloatType` 按需懒分配防 HDR 截断），高压缩曲面开 `anisotropy = 16`。
21. **正视零视差（单轨居中标尺 + `z = 0` 垂线 + 长焦镜头）**：
    - 单轨居中使标尺紧贴主平面（`z ≈ 0.76 cm`），垂向虚线留在 `z = 0` 消除透视偏斜；并排对称光学件正视采用长焦镜头（`fov ≈ 14°`）配完整 3D 镜片。
22. **3D 刚体 180° 旋转 vs 左手镜像与实像观测方向**：
    - 非对称发光体换至对侧须同步设 `scale.x = -1, scale.z = -1`（防左手镜像反字），底座指针保持 `scale.z = +1`；不透明 3D 实像视网膜相机置于 `+X` 朝 `-X` 观测“近”面。
23. **3D 高清 `Sprite`、像差光路与实体光阑**：
    - 中文 `Sprite` 统一 `≥ 640×160` + `LinearFilter` + `generateMipmaps = false` + `anisotropy = 16` + `depthWrite: false` + 高 `renderOrder`；F-LED 用无白框贴片阵；色差白光只画一遍（防 Z-fighting），焦点珠半径小于轴向色差并配垂线标尺防成团；后置畸变用全区间二分求近轴主光线；
    - 像散弧矢焦线沿 `(-dy, dx, 0)` 垂直**出射主光线**（禁硬编码竖直），配 3/4 立体斜视角防压扁 Z 向焦线与弧矢扇；彗差标出对称环带真实交点与焦面度量线，禁悬空孤点；
    - 可切前后的 3D 光阑禁 0 厚度 `RingGeometry` 且避开相机共面，改用实体厚板（`ExtrudeGeometry`）配偏置视角防压成细线。
24. **外部 GLB 减面零接缝与去中性法线贴图**：
    - 减面前先 `bmesh.ops.remove_doubles`（保留 Loop UV）焊合水密闭流形、清自定义法线并设 `export_tangents=False`；Albedo 降采样前做 UV 扩边，90%+ 中性平法线贴图直接断开。
25. **3D 骨骼动画四项铁律**：
    - 武器握拳网格与武器骨骼刚性绑定；360° 旋身/滚轮每步 `≤ 90°` 且做四元数半球对齐（`dot < 0` 取反）；`createSafeFrameLoop` 先存 `prevFrameTs` 再覆写 `lastFrameTs` 防 `dtSec === 0`；演武切换用 `crossFadeTo`。
26. **离线影棚 HDRI 桌面防泛白**：
    - 升级 `studio-512.hdr` 后下调 `environmentIntensity`（如 `0.58`）并压暗大桌面（`roughness ≈ 0.80, envMapIntensity ≈ 0.22`），同步绑定 `imageScene` 并在升级完成后 `requestFrame()`；卸载时短路 `upgradeStudioEnvironment` 防操作已释放 Renderer。
27. **多级光学正向光束与放大器官领域真源对齐（ADR-081）**：
    - 前级光束严格由前级参数正向唯一决定，禁从后级瞳孔反推；3D 放大解剖器官内部汇聚/发散点必须直接由领域引擎（含真实折射率 $n'$）的 `vitreousImageDistCm / retinaDistCm` 按轴向比例映射并求交曲率视网膜，**严禁在渲染层另起简化薄透镜公式致 3D 画面与 HUD 结论矛盾**；器官轴向拉伸须以角膜缘为缩放锚点防接缝裂开。
28. **带框镜片防 `transmission` 重影、外壳截断与跨背景正交配色**：
    - 嵌套/带框玻璃件禁开多层 `transmission` 吞内部透明物体或产生重影边，改用 `transparent: true, clearcoat: 1.0, depthWrite: false`；未入瞳背景光对不透明外壳求交截断；跨暖色器官与暗背景二次像采用正交高对比色，动态诊断 HUD 锁定行高。
29. **多模式单课复位单一真源**：
    - 抽取唯一 `getDefaultCameraPreset()` 供切模式、复位视角与重置（含 `R` 键）复用，`resetAll()` 须完整复位当前子模式全部状态；正视默认机位保持 `pos.x === target.x, pos.y === target.y`。
30. **后排可视性：薄片加厚与 `F/2F` 焦标分层遮挡**：
    - `+X` 朝向超薄发光体加厚为 3D 块（`~0.46 cm`），光线加粗（`0.11–0.14 cm`）配交错圆锥箭头；含不透明器材时开启 `depthTest` 或隐藏重合轴上环，Pass 3 必须保留 `inRange` 标记防超界 `2F` 环悬空。
31. **多 Pass 共享材质去重、Context 恢复与安全 GPU 释放**：
    - 多 Mesh 共享材质临时改写（如 Stencil 门户）用 `Map<Material, SavedState>` 去重并在 `try/finally` 恢复；多 Pass 改 `autoClear`/`renderTarget`/`clippingPlanes`/`scissor`/`layers` 均包 `try/finally`；
    - `webglcontextlost` 停帧，`webglcontextrestored` 重建 `PMREMGenerator` IBL；销毁 Rig 释放 `SpriteMaterial.map`、`SkinnedMesh.skeleton` 与晚到 GLB，跳过全局 `Sprite._geometry`；射线池复用单位几何体与缓存材质；
    - 运行期改 `opacity` 的材质创建须 `transparent: true`（`false` 会被 `OPAQUE` 强制 alpha=1）；帧 `clear()` 批重建的子材质推迟至下次 `clear()`/`dispose()` 释放（跳过缓存材质）防着色器反复重编译。
32. **3D 拖拽防护、`QualityGovernor` 连续帧隔离与双联零重渲染**：
    - 3D 拖拽 `{ capture: true }` 校验 `ev.isPrimary`/`activePointerId`/`intersectPlane` 后再 `stopImmediatePropagation()`，`setPointerCapture` 加 `try/catch`，补绑 `lostpointercapture`/`window.blur`；
    - `QualityGovernor.recordFrameDuration` 仅在连续动画帧喂入、休眠清零 `lastFrameTs`；双联相机同步走命令式 ref 回调（0 React 重渲染）。
33. **多模式残留隐藏、遮挡真源与实体导轨四端截断（《凸透镜成像》沉淀）**：
    - 多模式单课切模式提前 `return` 前须隐藏前模式独占组（`raysGroup`/`coneGroup`/`blindZoneGroup`/`occluderAssembly`），Playwright 1080p 须串测“前模式开辅助 → 切后模式”；
    - CPU/GPU/3D 遮挡与开孔抽单一 `SPEC` 常量并单测三端一致；遮挡激活时射线按同 `SPEC` 截断（`clipPrincipalRaysAtOccluder`）；
    - 带不透明导轨/桌面的 3D 台面以导轨顶面常量（`BENCH_TOP_CLIP_Y` / `RAIL_Y_CM + margin`）为单一边界真源同步守四端：① 全量光线与虚线解析截断；② 体积光锥与遮挡平面光束片挂 `clippingPlanes`（`localClippingEnabled = true`）；③ 盲区多边形 `yMin` 对齐顶面；④ 竖直拖拽下限防底座/夹具穿导轨（大倍率空间像示意层按教学语义另定）。
34. **教学符号真源、开放场线淡出与双联视口适配（《通电螺线管与安培定则》沉淀）**：
    - 方向性教学符号直接消费领域输出（如 `phys.frontCurrentDirection`），禁在渲染层重推；
    - 开放场线用 `TubeGeometry` `uv.x` 驱动两端 `smoothstep` 淡出（补 `#include <tonemapping_fragment>` / `#include <colorspace_fragment>`），脉冲光点端部收敛为 `0` 并在 `nonInferences` 声明非物理起止点；
    - 双联对比按单视口宽高比单独算适配倍率（URL 与切换同源）；盲区器件补显式视角按钮，多条微注放同一左下角堆叠容器防重叠。
35. **3D 共轭像剖切防误导、半透明虚像深度排序、AABB 平滑裁剪与无幽灵双向拖拽（《凸透镜成像》沉淀）**：
    - **禁仅切像不切物、禁裸切带字空壳**：对 `DoubleSide` 空心 3D 实像单侧施加 `z <= 0` 裁剪而不切原物，观众会透过切口反看实像背壁内表面（如立方体切掉前壁「后」面后直接露出背壁内侧「前」字），制造“深度未倒置 + 文字手性镜像”双重科学误导；无实体封口与同步物像剖切需求时，应优先保留真实完整立体；
    - **半透明双面虚像须显式设 `depthWrite: false`**：`transparent: true, side: DoubleSide` 的虚像网格保持默认 `depthWrite: true` 会在未排序绘制下产生自身遮挡黑缝与斑块缺失，须设 `depthWrite: false` 并配置后置 `renderOrder`；
    - **奇点近区禁整三角形硬剔除**：3D 射影变换在焦平面附近跨出显示盒时，整三角形丢弃会产生明显锯齿缺口；须用独立输出缓冲（防原地覆盖）叠加 6 平面 Sutherland-Hodgman AABB 平滑裁剪，并在整像越界时于 HUD 明示超界提示；
    - **双向拖拽同源限位与去“幽灵部件”约束**：物与透镜/器官均可沿导轨拖动时，两端拖拽必须共享同一领域层最小安全距真源（杜绝“拖物停住、拖镜反向怼穿”）；某模式已隐藏或拆下的器材（如光屏）严禁继续以其幽灵坐标限死其他元件的拖动范围。

# 3D 渲染、Blender 几何与 2D Canvas 性能红线（PhysicsVizLab 沉淀）

本文件从原 `physics-pitfalls.md` 拆出，专注 **Three.js / WebGL、Blender 坐标与拓扑、3D 角色运动学、2D Canvas 性能与录制管线**。涉及物理内核与求解器请读 [pitfalls-simulation.md](./pitfalls-simulation.md)；涉及排版、配色、离线打包与署名许可请读 [pitfalls-ui-and-delivery.md](./pitfalls-ui-and-delivery.md)。

---

## 一、3D 渲染调度、Blender 同步与运动学红线

### 1. 3D 按需渲染中 `OrbitControls.update()` 触发 $2^N$ rAF 分裂风暴
- **根因**：`tick()` 清零 `rafId` 后，`controls.update()` 同步触发 `'change'` 排入重复 rAF，叠加每帧 React `setState` 与 `pointermove` 重排导致卡死。
- **解法**：统一用 `src/render/frameScheduler.ts`（`createSafeFrameLoop`）单入口防重入；3D 标注改 DOM `ref` 直接更新（0 每帧 React 重渲染）；缓存 `canvasRect` 并用 12 三角形隐形代理盒替代全高模 Raycast。

### 2. Blender（Z-up）与 Three.js（Y-up）坐标/绕向不同源
- **解法**：以 `source.json` 为几何参数真源，Blender 导出与 Three.js `v3HelixSample()` 保持数学同构（≥ 36 段/圈）；高亮红线预构全长 `TubeGeometry`，运行期仅用 `O(1)` `geometry.setDrawRange()` 更新。

### 3. 3D 寻径角色按百分比切片或中心半径算弧长导致滑步、反曲与悬空
- **解法**：按**外表面真实 3D 弧长**（螺旋用 `R + r_wire`）驱动步态相位；正向运动学锁膝盖角为正，用 `computeLegSoleMinY(hipA, kneeA)` 实时贴地 `local Y = 0`，法向姿态用 `Matrix4.makeBasis(right, realUp, fwd)`。

### 4. 缺少超近景特写验收导致细节穿帮
- **解法**：初始视角左右对称摆正，点标签原地高亮脉冲不乱拉相机，外接箭头内收至 `t ≈ 0.24`；每次建模/视觉改动必须加拍关键部件超近景特写并用 `read_file` 目视复查。

### 5. 路径拐点瞬跳、非弧长滑步与帧率相关镜头 `lerp`
- **解法**：绕障曲线用 48 采样弧长 LUT 重参数化，交界窗口做 $C^1$ `smoothstep` + 四元数 `slerp`；机位过渡统一用 `src/domain/dynamics.ts` 二阶动力学（`createSecondOrderVec3` / `stepSecondOrderVec3`）按真实 `dt` 推进。

### 6. 3D 标牌全开 `depthTest: false` 透视穿帮 & 高速电流珠频闪
- **解法**：标牌默认 `depthTest: true` 尊重遮挡，向开放气隙并 `+Z` 前移避让，另配一键 `半透明` 按钮；电流改低速发光方向锥 + 单调相角累加，速度默认 `0.35×`，配关键角磁吸（如 `snapStepMotorAngle`）。

### 7. 3D 柔性导线穿模或硬截断折角
- **解法**：只外推样条控制点不硬截断顶点，复用 `src/render/clearance3d.ts`（`minClearanceToObstacles3D` + `minPolylineBendCos`）并写 Vitest 单测锁死全行程净空 `> 0` 且折角余弦 `> 0.92`。

### 8. 平滑着色管状网格平端盖未拆边产生色差
- **解法**：带平端盖或无缝对接的平滑柱面须对端盖边界执行 `bmesh.ops.split_edges`，锥度过渡前加等径保护环。

---

## 二、2D Canvas 与 React 生命周期性能红线

1. **禁止在含时间/滑块/进度依赖的 `useEffect` 内创建 `ResizeObserver`，且 2D 播放态 rAF 零 React 重渲染**：
   - 尺寸缓存与播放进度放 `useRef`，`ResizeObserver` 与 `window.resize` 挂在空依赖 `useEffect([], [])`，播放态 rAF 直接调 `drawRef.current()`（严禁每帧调父级 `setState` 触发全树重渲染与 `ResizeObserver` 重建，仅在暂停/拖拽结束/卸载时回写父级）；重复渐变提出循环外一次创建。
2. **持久热弛豫 / 阻尼 `rAF` 必须与滑块 React 重渲染生命周期解耦**：
   - 热弛豫 rAF 与 `visibilitychange` 绑定在挂载期单次 `useEffect`，参数变动只写 `ref` 并唤醒运行中的循环，避免拖动时反复 `cancelAnimationFrame` 冻结亮度。
3. **2D 实物电路接法顺序不当与贝塞尔走线引发导线交叉、穿元件**：
   - 无教学必要区分极性/上下顺序的等效对比接法，优先按元件左右方位对齐端子顺序（如 `A - C`、`B - D`、`B - A`、`D - C`）从拓扑上消除外导线交叉；
   - 外导线沿支架外侧/读数卡下方专用安全通道绕入，坚持“先画外导线 → 再画物理元件与本体 → 最后画读数卡片”绘制层级。
4. **2D 物理画布的顶部走廊标尺与光路安全裁切**：
   - 顶部留白走廊（全量程零重叠）可放同源色带的**绝对物理量标尺**（严禁单帧归一化）；几何光路与光束锥显式 `ctx.clip()` 止于光具座上方，不压刻度尺或角落水印。

---

## 三、3D 通用视觉、核显优化与磁场/天体场景专项红线

1. **3D LookDev 基线与共享资源释放（由 `eslint.config.js`、`src/contracts/render-lookdev.test.ts` 与 `src/contracts/scene-manifest.test.ts` 自动门禁）**：
   - 全站 3D 课强制接入 `createStudioRenderer`（禁裸 `new WebGLRenderer()`）、转台式 `createStudioOrbitControls`（禁 `TrackballControls`）、`createTeachingStudioEnv` + `upgradeStudioEnvironment`、`createQualityGovernor` 及阴影/微表面底座（`configureStudioKeyShadow` / `createLabMicroSurfaceMaps`，`high` 档启用 `PCFShadowMap`），并声明正式 GLB 与 `modelSpec`；
   - `disposeObject` 的 `TEXTURE_SLOTS` 禁含 `envMap`（防误毁共享 PMREM），须覆盖 `clearcoatMap`/`transmissionMap`/`thicknessMap`/`bumpMap`；2D 正视剖面机位对准包围盒中心 `(cx, cy, dist) -> (cx, cy, 0)`。
2. **3D 透明排序与量化 GLB UV 映射防坑**：
   - 渐变/半透明大桌面（`alphaMap + transparent: true`）必须设 `depthWrite: false` 与负 `renderOrder`（如 `-10`），防斜视角排序盖在空间像前方导致吞像变暗；
   - 运行期复用柱体垂直渐变材质覆盖 `EXT_mesh_quantization` 导出件（如蜡泪帽）时，须用新 `Float32BufferAttribute` 按局部高度重算 UV（禁原地改写只读量化属性）并留 ~1.8% 径向清隙防共面锯齿。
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
9. **浏览器 `MediaRecorder` 陷阱与精确 360° FFmpeg 导出**：
   - 正式高清视频走 Playwright 逐帧 PNG + FFmpeg `pipe:0`（`libx264` BT.709 `yuv420p` `+faststart`）与确定性角度钩子；交互式 `MediaRecorder` 取消时禁仅在 `stop()` 前清 `recordedChunks`（会补发最后 chunk），须用 `recordCancelled` 标记并在录屏期禁用切场景。
10. **AgX 下 3D 教学语义指示物防洗色**：
    - 物理教具走 `AgXToneMapping` + PBR；高饱和教学指示物（箭头/胶囊/受力标）升级为受光 PBR 时，须保留 `toneMapped: false` 并收敛 `emissiveIntensity ≤ 0.36`、`envMapIntensity ≤ 0.35`，防鲜红/明黄被 AgX 洗成灰粉/米色。
11. **离线单课多 URL 预设截屏防 `#hash` 复用**：
    - `useState` 初始读 `readMergedUrlParams()` 时，同一 Playwright `page` 仅切 `#hash` 不会重建状态；批量截屏须每个预设新开 `browser.newPage()` 或先跳 `about:blank`。
12. **Three.js 0.187 `renderTransmissionPass` 双 Pass 透射隔离**：
    - `renderTransmissionPass` 直接渲染 `opaqueObjects`，静态 `camera.layers` 无法把不透明虚拟像体排除出玻璃透射，亦禁改 `transparent: true` 破深度；须拆独立 `imageScene` 在 Pass 2 以 `autoClear = false` 叠加渲染并及时恢复。
13. **WebGL2 GLSL 奇点、蒙皮 `onBeforeCompile` 与线性 Mipmap 纹理**：
    - 分母禁 `sign(D) * max(abs(D), eps)`（`sign(0.0) == 0.0`），统一用 `sideSign = (D < 0.0) ? -1.0 : 1.0`；`smoothstep(edge0, edge1, x)` 严禁 `edge0 >= edge1`（GLSL UB），递减平滑一律写 `1.0 - smoothstep(lo, hi, x)`；
    - `SkinnedMesh` `onBeforeCompile` 在 `#include <skinning_vertex>` 后替换 `#include <project_vertex>`，`DoubleSide` 勿重复翻转 `gl_FrontFacing`；物理强度查找纹理须配 `LinearSRGBColorSpace` + `LinearMipmapLinearFilter` + `textureLod` + `[0, 1]` 越界判零。
14. **GLB 交错缓冲（`InterleavedBufferAttribute`）安全顶点提取**：
    - `@gltf-transform` 导出的 GLB 常为交错缓冲，CPU 读顶点严禁 `new Float32Array(attr.array)`，必须用 `getX/Y/Z(i)` 逐元素解包，裁剪跳过越界三角形时同步紧缩 UV。
15. **光学暗室白屏线性色空间与物像同色**：
    - 线性 `WebGLRenderTarget` 下未受光白屏基底控在 `0.28–0.34`，按 `c_linear ≈ c_sRGB^2.2` 换算投影色（物/实像/虚像 1:1 同色），光源发光半径与 3D 光源等大防缩小实像笔画过粗。
16. **3D 标尺反拉伸、透镜轮廓与动态支架**：
    - 高长宽比 3D 标尺 `CanvasTexture` 先 `ctx.scale(canvasAspect / physicalAspect, 1)` 并留端座保护边；玻璃透镜靠 `ior`/`clearcoat`/`sheen` 与倒角显厚薄，凹透镜仅用前后外沿细环；可升降/燃短支架立杆须随底面高度实时缩放防穿灯箱。
17. **3D 双轴拖拽轴向锁死**：
    - 斜视角双轴拖拽在起步超 `~0.35 cm` 后按 `|dy| > |dx| * 1.25` 锁定纯水平或竖直单轴，辅以「中心对齐」复位。
18. **3D `useEffect` 初始化顺序防 TDZ**：
    - 调用 `loop.requestFrame()` 的条件分支（如分屏初始机位 `applyCameraPoseRef`）严禁放在 `const loop = createSafeFrameLoop(...)` 声明前。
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
    - 中文/符号 `Sprite` 与文字 `CanvasTexture` 复用 `sharedOpticsPrimitives.ts`（`configureCrispTextTexture` / `createOpticsLabelSprite` / `createOpticsColorLegendSprite`：1.5×、`≥192 px`、`LinearFilter`、禁 Mipmap、`depthWrite:false`），禁本地手写（`src/contracts/crisp-text-texture.test.ts` 拦截）；F-LED 用无白框贴片阵；色差白光只画一遍（防 Z-fighting），焦点珠半径小于轴向色差并配垂线标尺防成团；后置畸变用全区间二分求近轴主光线；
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
32. **3D 拖拽防护、`QualityGovernor` 连续帧隔离与离屏/双联防阻塞**：
    - 3D 拖拽 `{ capture: true }` 校验 `ev.isPrimary`/`activePointerId`/`intersectPlane` 后再 `stopImmediatePropagation()`，`setPointerCapture` 加 `try/catch`，补绑 `lostpointercapture`/`window.blur`；
    - `QualityGovernor.recordFrameDuration` 仅在连续动画帧喂入、休眠清零 `lastFrameTs`，且**严禁在 `frameLoop` 每帧调用 `governor.setMode()`**（其内部会 `resetSamples()` 导致自动降级永不触发，仅在 `qualityMode` 变更时调用）；双联相机同步走命令式 ref 回调（0 React 重渲染）；隐藏承接屏时跳过离屏重着色器 Pass，双联且降级至 `safe` 档时节流持续微动并停掉无上限 `rAF` 空转，防软件渲染 / 低端核显阻塞交互。
33. **多模式残留隐藏、导轨四端截断与遮挡单源（《凸透镜成像》沉淀）**：
    - 切模式提前 `return` 前须隐藏前模式独占组（`raysGroup`/`coneGroup`/`blindZoneGroup`/`occluderAssembly`），Playwright 1080p 串测切模式零残留；
    - 导轨顶面 `BENCH_TOP_CLIP_Y` 同步守四端：光线解析截断、体积光锥 `uBenchTopClipY`、盲区 `yMin` 与拖拽下限；
    - 遮挡几何与位置单源归口 `src/domain/optics/occlusionModel.ts`（`computeAttachedOccluderVisualXCm`/`resolveEffectiveOpticalOccluderXCm`/`clampOccluderXCm`）与 `src/render/optics/occluderGlsl.ts`（`ONE_OCCLUDER_SPEC` 派生四端顶点零硬编码），有限卡本影按交点 `xApex` 构凸多边形。
34. **体积光锥解析平滑遮挡、3D 立体本影盲区与散焦去莫尔纹**：
    - **禁 CPU 切圆锥与稀疏离散采样**：空心双面光锥外壳禁跑 9–25 taps 离散采样（双壁叠加易生锯齿尖刺/噪点），未命中光源禁回退 `return 1.0` 造伪亮；扩展光源挡板优先用解析 $C^\infty$ 平滑遮挡（0 循环），小孔遮挡（1 字屏）按圆孔真实包络生成 3D 光束并将入射端钳位在板内消悬空断口；
    - 3D 立体本影盲区按 `xLeftCm = -u` 截断在光源平面防穿背，保留 `z = 0` 紫色虚线主边界；Fibonacci 孔径积分叠 `rJitter`/`tapSpacing` 去莫尔纹，右侧贴屏走平滑 `occluderTransmittance` 消硬跳变。
35. **教学符号真源、开放场线淡出与双联视口适配（《通电螺线管与安培定则》沉淀）**：
    - 方向性教学符号直接消费领域输出（如 `phys.frontCurrentDirection`），禁在渲染层重推；
    - 开放场线用 `TubeGeometry` `uv.x` 驱动两端 `smoothstep` 淡出（补 `#include <tonemapping_fragment>` / `#include <colorspace_fragment>`），脉冲光点端部收敛为 `0` 并在 `nonInferences` 声明非物理起止点；
    - 双联对比按单视口宽高比单独算适配倍率（URL 与切换同源）；盲区器件补显式视角按钮，多条微注放同一左下角堆叠容器防重叠。
35. **3D 共轭像剖切、半透明虚像与双向拖拽（《凸透镜成像》沉淀）**：
    - **禁仅切像不切物**：对 `DoubleSide` 空心 3D 实像单侧裁剪而不切原物会导致透过切口反看背壁内侧，制造深度与手性双误导；
    - **半透明虚像须 `depthWrite: false`** 并配后置 `renderOrder`，防未排序绘制黑缝；
    - **奇点近区禁整三角形硬剔除**：改用独立输出缓冲 + 6 平面 Sutherland-Hodgman AABB 平滑裁剪，整像越界时于 HUD 明示提示；
    - **双向拖拽同源限位与去“幽灵部件”约束**：物与透镜/器官共用领域层最小安全距真源，隐藏/拆下器材（如光屏）禁限死其他元件拖动。
36. **3D 拖拽与拾取红线（全仓拖拽审计沉淀）**：
    - **统一控制器与平面**：复用 `src/render/threePointerDrag.ts` 与 `ThreeSceneHost.ts` 的 `computeAdaptiveDragPlane`，防端视/俯视卡死、失焦不复位或切视角阻尼漂移；
    - **近距多物体拾取**：优先命中 `isObjectChainVisible` 可见实体，Hitbox 兜底；独立 Rig 显式入列，相对坐标部件反向补偿；近景大体积实体（如眼球特写）须置 `dragHitbox.visible = false`，防代理盒透视放大遮挡空白劫持 `OrbitControls` 旋转；
    - **浏览器门禁**：`tests/e2e/drag-interactions.spec.ts` 实测悬停 `grab` 与拖动改值。
37. **空间像导轨裁剪、相机预设构图与标尺徽章防碰撞（《凸透镜成像》沉淀）**：
    - 放大倒立空间像常驻挂接 `[benchTopClipPlane]` 防穿出标尺；挂 `clippingPlanes` 子树内的自定义 `ShaderMaterial` 须开 `clipping: true` 并补 `#include <clipping_planes_*>` chunks；镜像分屏（`xSign=-1`）须成对乘两轴 `scale.set(xSign*sx, sy, xSign*sz)` 保 `det>0` 防 `FrontSide` 内翻，且父层拖拽回调须对镜像轴取反；
    - 正面视图 `pos.x === target.x` 配温和俯角（`~5°`）；3D 正交特征线投影夹角 `>50°`；标尺徽章按最小缩放实际宽度判重叠，仅真重叠时下移。
38. **缓存图片防 TDZ**：共享 `HTMLImageElement` 首次加载后 `complete === true`，构造期禁同步调 `onReady()`，仅在异步 `load` 回调并设 `disposed` 守卫；2D 铭牌 `load` 在 mount 注册、unmount 解绑。
39. **渲染与性能红线**：
    - `smoothstep` 射线设 `depthWrite: false`；深度预写与主网格同步显隐；`clear()`/`disposeObject` 释放 `InstancedMesh`；副相机同步 `layers.mask`，门户补 `#include <tonemapping_fragment>`；`onRestored` 重建 FBO 并刷新 `shadowMap`；Billboard 在 Pass 1 前同步；
    - 动态 VBO 仅 `count > 0` 时调 `clearUpdateRanges()` + `addUpdateRange()`；重型 Rig/GLB 按模式懒加载；静止/改参按 `QualityTier` 限频；2D 避用 `ctx.roundRect()`，缓存静态轨迹并对标签防撞。
40. **弹簧相位、实例化着色器、空间像半影与解析光源**：
    - `railMotion` 过渡期，门户/小窗/标牌读 `railMotion.getCurrent()`；`webglcontextrestored` 全树置 `CanvasTexture`/`DataTexture` `needsUpdate = true`；高频微动封顶 `<= 64` taps，多边形 SDF 用 `const` + AABB 早退；
    - 子树 `onBeforeCompile` 跳过 `ShaderMaterial`、保留 `customProgramCacheKey` 前缀，算世界坐标须加 `#ifdef USE_INSTANCING` 乘 `instanceMatrix`（防实例按原点算遮挡）；
    - 3D 空间像禁硬 `discard` 挖洞，改按孔径圆盘重叠占比做连续本影/半影 `alpha` 调制；离屏积分小光源（烛焰/LED）对焦用 AABB 早退+零超越函数解析采样，并与 3D 实物及离焦 Mipmap 1:1 等宽。
41. **多模式 3D 物理隔离与单 `WebGLRenderer` `setScissor` 多视口（跨课架构红线）**：
    - **禁上帝 Canvas**：多子模式 3D 课不得将全部 Rig/Scene/Pass 塞入单个巨型组件；应抽共享宿主底座（如 `src/render/optics/opticsSceneHost.ts`）+ 每模式独立轻量 Canvas，切模式直接 Unmount/Mount 彻底销毁防跨模式残留与 Pass 覆写；
    - **单 Renderer 分屏**：双联/多视口对比统一采用**单 `WebGLRenderer` + `setScissor`/`setViewport` + `threePointerDrag` `mapClientToNdc`**（严禁双 `<Canvas>` 双 WebGL 上下文致显存翻倍与主线程饿死），并保持单/双视口共用常驻组件实例、上视口切无角标背景防切换闪烁与角标重复；
    - **稳态仿真反过度运动学**：无时间积分的稳态物理课仅保留极简相机过渡，禁叠加多层惯性弹簧/冗余参数阻尼器制造过渡期状态不同步。
42. **离屏目标恢复、悬停轻路径与物理防穿模（《凸透镜成像》重构沉淀，ADR-085）**：
    - **所有 3D Canvas 必绑上下文恢复**：凡持有离屏 `WebGLRenderTarget`（如光屏孔径、视网膜画中画）或指针拖拽控制器的子 Canvas，须在 `createOpticsSceneHost` 同步传入 `onContextLost`（`dragController.reset(true)` 防 `OrbitControls` 永久锁死）与 `onContextRestored`（释放并重置 RT + 触发重同步）；
    - **分屏 `onHover` 禁重建几何**：单 Renderer 双视口拾取/悬停时，切换另一视口仅临时交换可拖元件的 `position / scale` 并 `updateMatrixWorld(true)`，严禁在 `pointermove` 路径调用完整 `syncScene` 重建光线与着色器；
    - **自动对焦与拖拽共享机械限位**：自动对焦/一键吸附写回的纵向偏移须与 3D 手动拖拽共用同一机械安全下界（如光屏 `screenOffsetYCm >= -0.7 cm`），防止实像偏低时器材穿模插进导轨。

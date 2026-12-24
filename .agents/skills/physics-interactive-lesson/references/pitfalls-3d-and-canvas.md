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

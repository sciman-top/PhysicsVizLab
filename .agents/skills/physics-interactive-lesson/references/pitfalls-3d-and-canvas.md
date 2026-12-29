# 3D 渲染、Blender 几何与 2D Canvas 性能红线（PhysicsVizLab 沉淀）

专注 **Three.js / WebGL、Blender 坐标与拓扑、3D 运动学与光学渲染、2D Canvas 性能**。物理求解见 [pitfalls-simulation.md](./pitfalls-simulation.md)；排版、配色与离线交付见 [pitfalls-ui-and-delivery.md](./pitfalls-ui-and-delivery.md)。

---

## 一、Three.js 宿主、调度、资源释放与多视口架构

1. **防 rAF 分裂与零每帧 React 重渲染**：
   - 统一用 `src/render/frameScheduler.ts`（`createSafeFrameLoop`）单入口防重入；先存 `prevFrameTs` 再覆写 `lastFrameTs` 防 `dtSec === 0`；禁止在 `const loop = ...` 声明前调用 `loop.requestFrame()`（TDZ）；
   - 3D 投影标签文本用 `useMemo` 缓存，`rAF` 内仅直接写 DOM `ref` 的 `style.transform = translate3d(...)`（禁用 `backdrop-filter: blur`）；静止、暂停且阻尼收敛后 `frameLoop` 返回 `false` 自动休眠；
   - `QualityGovernor.recordFrameDuration` 仅在连续动画帧喂入、休眠清零 `lastFrameTs`，**严禁在 `frameLoop` 每帧调用 `governor.setMode()`**（会 `resetSamples()` 致降级永不触发）。
2. **LookDev、HDRI 与共享资源释放（由 ESLint + `render-lookdev.test.ts` 守卫）**：
   - 全站 3D 课强制接入 `createStudioRenderer`、`createStudioOrbitControls`、`createTeachingStudioEnv` + `upgradeStudioEnvironment`、`createQualityGovernor`；
   - 升级 `studio-512.hdr` 后下调 `environmentIntensity`（如 `0.58`）并压暗大桌面（`roughness ≈ 0.80, envMapIntensity ≈ 0.22`），同步绑定副场景并 `requestFrame()`；卸载时短路异步升级回调；
   - `disposeObject` 的 `TEXTURE_SLOTS` **禁含 `envMap`**，须覆盖 `clearcoatMap`/`transmissionMap`/`thicknessMap`/`bumpMap` 与 `InstancedMesh`；销毁 Rig 释放 `SpriteMaterial.map`、`SkinnedMesh.skeleton` 与晚到 GLB，跳过全局 `Sprite._geometry`；动态 VBO 仅 `count > 0` 时调用 `clearUpdateRanges()` + `addUpdateRange()`。
3. **WebGL 上下文丢失与恢复**：
   - 凡持有离屏 `WebGLRenderTarget` 或拖拽控制器的 3D Canvas，均须绑定 `onContextLost`（停帧 + `dragController.reset(true)` 防 `OrbitControls` 锁死）与 `onContextRestored`（重建 `PMREMGenerator` IBL、重置 FBO、`shadowMap` 与 `CanvasTexture`/`DataTexture` `needsUpdate = true`）。
4. **多模式 3D 物理隔离与单 Renderer 多视口（ADR-085）**：
   - **禁上帝 Canvas**：多子模式 3D 课应抽共享宿主底座（如 `opticsSceneHost.ts`）+ 每模式独立轻量 Canvas，切模式直接 Unmount/Mount 彻底清除跨模式残留；若单组件切模式提前 `return`，须先隐藏前模式独占组；
   - **单 Renderer 分屏**：双联对比统一用**单 `WebGLRenderer` + `setScissor`/`setViewport` + `mapClientToNdc`**（禁双 `<Canvas>` 双上下文），双联相机同步走命令式 ref 回调，隐藏承接屏跳过离屏重 Pass；分屏 `onHover` 仅交换可拖元件 `position/scale` 并 `updateMatrixWorld(true)`，**严禁在 `pointermove` 重建几何或着色器**；
   - 稳态无积分物理课仅保留极简相机过渡（`cameraMotionRig.ts` / `dynamics.ts` 二阶阻尼），不叠多层冗余弹簧。
5. **多模式复位单一真源**：
   - 抽取唯一 `getDefaultCameraPreset()` 供切模式、复位视角与 `R` 键复用，`resetAll()` 完整复位当前子模式全部状态；正视默认机位保持 `pos.x === target.x, pos.y === target.y` 配温和俯角（`~5°`）。

---

## 二、3D 拖拽、拾取与运动学

1. **统一拖拽与自适应平面**：
   - 复用 `src/render/threePointerDrag.ts` 与 `ThreeSceneHost.ts` 的 `computeAdaptiveDragPlane`；在 `{ capture: true }` 校验 `ev.isPrimary`/`activePointerId`/`intersectPlane` 后再 `stopImmediatePropagation()`，`setPointerCapture` 包 `try/catch`，补绑 `lostpointercapture`/`window.blur`；
   - 近距多物体优先命中 `isObjectChainVisible` 可见实体，Hitbox 兜底；近景大体积实体（如眼球特写）置 `dragHitbox.visible = false` 防劫持旋转；双轴拖拽起步超 `~0.35 cm` 按 `|dy| > |dx| * 1.25` 锁单轴；地球贴表拖拽用隐形同心球 `earthDragSphere` 优先取正面交点；
   - 自动对焦/吸附写回的偏移须与 3D 手动拖拽共用同一机械限位（如 `screenOffsetYCm >= -0.7 cm`），隐藏/拆下器材禁限死其他元件拖动；新拖拽交互须入 `tests/e2e/drag-interactions.spec.ts`。
2. **Blender（Z-up）↔ Three.js（Y-up）同源与网格拓扑**：
   - 几何参数以 `*.source.json` 为唯一真源；平滑管状件带平端盖须对端盖边界 `bmesh.ops.split_edges`，锥度过渡前加等径保护环；外部 GLB 减面前先 `remove_doubles`（保留 Loop UV）焊合水密、清自定义法线并 `export_tangents=False`，断开 90%+ 中性平法线贴图；
   - CPU 读取 `@gltf-transform` 量化交错缓冲（`InterleavedBufferAttribute`）严禁 `new Float32Array(attr.array)`，必须用 `getX/Y/Z(i)` 逐元素解包；覆盖量化件 UV 须新建 `Float32BufferAttribute`（禁原地改只读属性）。
3. **3D 寻径、柔性导线与骨骼动画**：
   - 寻径按外表面真实 3D 弧长驱动步态，绕障曲线用 48 采样弧长 LUT + $C^1$ `smoothstep` + 四元数 `slerp`；柔性导线只外推控制点，复用 `src/render/clearance3d.ts` 单测锁净空 `> 0` 且折角余弦 `> 0.92`；
   - 骨骼握持刚性绑定；360° 旋身每步 `≤ 90°` 且做四元数半球对齐（`dot < 0` 取反）；切换用 `crossFadeTo`。

---

## 三、3D 着色器、透明排序、光学与电磁专项红线

1. **AgX 色空间、自定义 Shader 与透明排序**：
   - `ShaderMaterial` 输出线性色须在片元末尾补 `#include <tonemapping_fragment>` 与 `#include <colorspace_fragment>`；高饱和教学指示物（光线/箭头/焦标/发光体/离屏展面）设 `toneMapped: false` 并收敛 `emissiveIntensity ≤ 0.36` 防 AgX 洗灰漂粉；
   - 渐变大桌面（`alphaMap + transparent`）与半透明虚像须 `depthWrite: false` + 明确 `renderOrder`；运行期改 `opacity` 的材质创建时即设 `transparent: true`；
   - `smoothstep(edge0, edge1, x)` 严禁 `edge0 >= edge1`（GLSL UB），递减写 `1.0 - smoothstep(lo, hi, x)`；分母禁 `sign(D) * max(abs(D), eps)`（`sign(0) == 0`），改用 `(D < 0.0) ? -1.0 : 1.0`；
   - 子树 `onBeforeCompile` 跳过 `ShaderMaterial`、保留 `customProgramCacheKey` 前缀，算世界坐标加 `#ifdef USE_INSTANCING` 乘 `instanceMatrix`；挂 `clippingPlanes` 的自定义 `ShaderMaterial` 须开 `clipping: true` 并补 `#include <clipping_planes_*>`；`SkinnedMesh` 在 `#include <skinning_vertex>` 后替换 `#include <project_vertex>`。
2. **多 Pass 透射隔离与顶层锚点分层**：
   - Three.js `renderTransmissionPass` 会渲染不透明虚拟像体：须将像体拆入独立 `imageScene`（Pass 2，`autoClear = false`），顶层 `depthTest: false` 锚点抽入 `overlayScene`（Pass 3），放大镜/视网膜小窗过滤 `overlayScene`；多 Pass 改 `autoClear`/`renderTarget`/`clippingPlanes`/`scissor`/`layers` 与共享材质临时覆写均包 `try/finally` 恢复；
   - 嵌套/带框玻璃件禁多层 `transmission`（吞内部透明物/重影边），改用 `transparent: true, clearcoat: 1.0, depthWrite: false`；`loupeRt >= 1024×1024`（WebGL2 优先 `HalfFloatType` 懒分配），高压缩曲面开 `anisotropy = 16`。
3. **光学 3D 渲染与遮挡红线**：
   - **单条光线全程同色**（虚延长线用同色虚线），厚透镜返回真实前球面交点，物理量纲与 `VIS_SCALE` 严格一致；前级光束由前级参数正向唯一决定，放大解剖器官内部汇聚点直接按领域层 `vitreousImageDistCm / retinaDistCm` 映射，禁渲染层另起薄透镜公式；
   - 导轨顶面 `BENCH_TOP_CLIP_Y` 同步截断光线、体积光锥、盲区与空间像；遮挡几何单源归口 `occlusionModel.ts` + `occluderGlsl.ts`（禁 CPU 切圆锥与空心光锥跑稀疏离散采样，优先解析 $C^\infty$ 遮挡；3D 空间像按孔径重叠占比做连续半影 `alpha`，禁硬 `discard` 挖洞；奇点近区用 6 平面 Sutherland-Hodgman AABB 平滑裁剪，禁单侧只切像不切物）；
   - 镜像分屏（`xSign = -1`）成对乘两轴 `scale.set(xSign*sx, sy, xSign*sz)` 保 `det > 0` 防内翻，父层拖拽回调对镜像轴取反；非对称发光体 180° 换侧同步 `scale.x = -1, scale.z = -1`；
   - 高清文字 `Sprite` 统一复用 `sharedOpticsPrimitives.ts`（`crisp-text-texture.test.ts` 守卫）；标尺反拉伸先 `ctx.scale(canvasAspect / physicalAspect, 1)`，单轨居中 + `z = 0` 垂线 + 长焦（`fov ≈ 14°`）消视差；光阑用实体厚板（`ExtrudeGeometry`）禁 0 厚度环；像散弧矢焦线沿 `(-dy, dx, 0)` 垂直出射主光线。
4. **电磁场线、探针与核显优化**：
   - Windows WebGL `THREE.Line` 锁死 1px：参考虚线改 3D 细圆柱虚线段，外部场线用 `TubeGeometry` 合批 + 视图深度 `smoothstep` 近镜淡出，开放场线用 `uv.x` 两端淡出；场线光点按物理弧长恒速推进（`phaseSpeed = targetWorldSpeed / arcLen`），禁按 `[0, 1]` 参数推进；
   - 方向性教学符号直接消费领域输出（禁渲染层重推）；探针安全半径避让实体（地球水平指南针 `minR = 1.12`，3D 自由磁针 `>= 1.36`，地理正北虚线置磁针下方 `y = -0.055`）；永磁体两极红 N / 蓝 S 材质在 `scene-manifest.test.ts` 锁定；
   - 希沃 4K 核显禁常开全屏 `UnrealBloomPass`，用 GLSL 加法柔光粒子与单个 `InstancedMesh` 铁屑替代；地球离线贴图放 `src/assets/earth/` 并登记 `REUSE.toml`。

---

## 四、2D Canvas、React 生命周期与录制

1. **零重渲染与生命周期解耦**：`ResizeObserver` / `window.resize` 与持久热弛豫 rAF 挂在空依赖 `useEffect([], [])`，播放态 rAF 直接调 `drawRef.current()`，参数变动只写 `ref`；重复渐变提到循环外；2D 避用 `ctx.roundRect()`。
2. **缓存图片防 TDZ**：共享 `HTMLImageElement` 构造期禁同步调 `onReady()`，仅在异步 `load` 回调并加 `disposed` 守卫。
3. **2D 电路走线与光路裁切**：按元件方位对齐端子消交叉，按“外导线 → 元件本体 → 读数卡”顺序绘制；顶部走廊标尺须为绝对物理量标尺（禁单帧归一化），光路显式 `ctx.clip()` 止于光具座上方。
4. **录制与批量截屏**：正式高清视频走 Playwright 逐帧 + FFmpeg `pipe:0`（BT.709 `yuv420p` `+faststart`）；`MediaRecorder` 取消用 `recordCancelled` 标记；批量 URL `#hash` 截屏须每预设新开 `page` 或先跳 `about:blank`。

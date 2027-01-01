# 3D 渲染、Blender 几何与 2D Canvas 性能红线

## 一、rAF 调度、React 边界与 GPU 生命周期
1. **防 rAF 分裂与 TDZ**：一律使用 `src/render/frameScheduler.ts` 的 `createSafeFrameLoop`，确保组件卸载/重挂载不会留下孤儿动画循环，避免未初始化引用（TDZ）。
2. **rAF 内零 React 重渲染**：高频帧循环与拖拽直接操作 `ref` / Three.js 对象 / Canvas 2D；仅在低频状态变化（模式切换、读数离散跳变）时节流同步到 React UI。
3. **`QualityGovernor` 禁每帧调用 `setMode()`**：画质降档/升档由 `qualityGovernor.ts` 内部带滞回管理，外部仅在模式真正切换时调整 DPR、像素上限、阴影与 `scene.environmentIntensity`。
4. **资源释放、HDR 防竞态与上下文恢复**：
   - 卸载时经 `ThreeSceneHost.ts` 的 `disposeObject` 释放几何体/材质/贴图（内置 `Set` 去重），**严禁误释放共享 `envMap` / HDRI**；同时必须显式释放 `disposeObject` 管不到的三类资源：① `DirectionalLight.shadow.dispose()`（2048² 阴影 RenderTarget）、② 被 `reparent` 移出 GLB 根节点的子总成（如独立 `probeAnchor`）、③ 异步 `loadStudioGltf` 回调内遇到 `if (disposed)` 时的 `disposeObject(gltf.scene)`；
   - 异步调用 `upgradeStudioEnvironment` 必须配合 `envEpoch`、`shouldAbort` 与 `{ disposePrevious: false }`，防组件卸载或上下文恢复期间触发双 `dispose()`；异步图像解码（`Image.onload` 生成 `CanvasTexture`）与 `MediaRecorder.onstop` 也必须检查 `disposed` 并在 `dispose()` 清空回调与停止全部 `MediaStreamTrack`；`MediaRecorder` 启停须绑定单调递增 `recordingGen` 序号（`onstop` 遇 `session.gen !== recordingGen` 直接退出，防「开始→取消→立即重开」旧回调误杀新会话），且像素比提升与首帧渲染须纳入同一 `try/catch` 确保异常还原 DPR；
   - 必须接入 `bindWebGLContextRecovery`：**所有 3D 画布的 `createSafeFrameLoop` 与 `requestRender` 入口都必须同时拦截 `disposed || pageHidden || contextLostFlag`**（并在 `onLost` 中止录屏/停止上报 ready）；在 `webglcontextrestored` 时重建 PMREM 环境贴图、复用 `ThreeSceneHost.ts` 导出的 `refreshProceduralTextures([...])`、置 `shadowMap.needsUpdate = true` 并请求重绘；离屏 `WebGLRenderTarget` 必须 `dispose()` 后重建新实例（不可仅调同尺寸早退的 `setSize()`）并重新绑定新 `rt.texture` 到消费材质。
5. **按需渲染唤醒与空闲微动节流禁误伤交互**：静止画面禁止无条件 `return true` 60 Hz 空转或每帧全网格遮挡 Raycast（按相机矩阵与状态键缓存）；按需休眠架构下启动 360° 录屏或自动运镜时，必须显式调用 `requestRender()` 唤醒循环，否则暂停态启动录屏会卡死在 0%；仅保留低幅度微动效而将主循环节流至 24–30fps 时，**严禁只用 `cameraMotion.isActive()` 判定相机静止**（会漏掉手拖 `OrbitControls`、阻尼惯性衰减与 `ResizeObserver` 视口变更，导致旋转视角卡顿）；必须由场景宿主统一维护 `viewDirty`（覆盖 `controls` 变更/阻尼、`flyTo` 即时切镜与 `updateSize()`）并在每帧渲染后清零。
6. **固定 16:9 画板下 `resize` DPR 口径、后台休眠与贴图槽单源**：`pvl-fixed-canvas` 锁定 `1920×1080` 后，窗口缩放时 `container.clientWidth/Height` 不变且 `--pvl-stage-scale` 异步更新，同步调用 `getEffectiveCanvasScale()` 会读到旧值；场景宿主须同时监听 `window.resize` 与 `window.visualViewport?.resize`，经 `requestAnimationFrame` 延迟调用 `updateSize()`。调用 `computeCappedPixelRatio(cssHeight, rawDpr, tier)` 时第一参数**必须传逻辑高度 `h`（严禁乘以 `effectiveScale`）**，否则小屏缩放下 `effectiveScale < 1` 会反向放大 `heightCapDpr` 击穿核显像素上限。同时接入 `bindPageVisibilityPause` 切后台复位帧时间戳，上下文恢复刷新程序化贴图统一调用 `ThreeSceneHost.ts` 导出的 `refreshProceduralTextures`（覆盖 `TEXTURE_SLOTS` 与 `ShaderMaterial.uniforms`）。
7. **跨模式切换零显存开销防 WebGL 黑闪**：多模式卸载/重建单上下文 `WebGLRenderer`（`alpha: false`）时，画布挂载到首帧 rAF 完成间会露出未绘制的 `#000000` 黑屏。应将舞台/画布容器 CSS 背景对齐 `createStudioBackdropTexture()` 棚拍渐变，画布初始 `opacity: 0`（尊重 `prefersReducedMotion()`），仅在 `options.onFrame` 前后观测到 `renderer.info.render.frame` 真正递增（确认已执行真实绘制、非早退或异常）后再翻转 `opacity: 1`；上下文丢失时重置并在恢复首帧重显。

## 二、多视口、多 Pass 与 GLSL 着色硬坑
1. **单 `WebGLRenderer` 多视口、HTML 边框同源对齐与离屏 `HalfFloatType` 精度**：需要画中画/分屏观察（如人眼视角 + 主光具座）时，必须在同一 `WebGLRenderer` 内用 `setViewport` + `setScissor` 分区绘制，严禁创建第二个 WebGL 上下文；分区尺寸须经 `renderer.getSize(tmp)` 读取当前绘图缓冲逻辑像素（避免与延迟 `rAF` resize 产生单帧失步）；**WebGL 裁剪视口偏移与外层 HTML 叠加边框宽度必须保持单源数值一致**（只改 CSS 宽度会导致圆窗/画中画与外框错位，须以截图目视校验）。WebGL2 离屏 HDR 或低照度线性渲染目标（如暗屏投影防 8-bit 色阶断层）必须同时探测 `EXT_color_buffer_float || EXT_color_buffer_half_float` 再启用 `HalfFloatType`（回退 `UnsignedByteType`），勿只测 full float 导致部分核显静默降级。
2. **多 Pass 状态隔离与恢复**：若使用独立 `overlayScene` / `imageScene` 或透射 Pass，必须用 `try { ... } finally { ... }` 恢复 `autoClear`、`scissorTest`、`renderTarget` 与相机层，并隔离透射 Pass 防止教学标注被折射重影。
3. **GLSL 与 AgX 色调映射硬坑**：
   - GLSL 中严禁 `smoothstep(a, b, x)` 出现 `a >= b`（标准未定义行为，部分核显出 NaN 黑块）；
   - `sign(0.0) == 0.0`，需要 ±1 符号时改用 `x >= 0.0 ? 1.0 : -1.0`；
   - AgX 下 **GLSL1** 自定义 `ShaderMaterial` 若需融入棚拍曝光，片元末尾须补 `#include <tonemapping_fragment>` 与 `#include <colorspace_fragment>`；但在 **`glslVersion: GLSL3`（`#version 300 es`）** 下严禁 `#include <colorspace_fragment>`（会展开为未声明的 GLSL1 `gl_FragColor` 导致着色器静默编译失败全黑，且 Node 单测全绿），必须直接输出 `fragColor = linearToOutputTexel(vec4(col, 1.0));` 并在线性空间计算辐射；纯教学高亮指示物/光束可设 `toneMapped: false` 保色彩辨识度。
4. **`MeshPhysicalMaterial.transmission` 跳过后方透明体**：Three.js 默认 `transmissionPass` 只重绘不透明物体，玻璃后方的体积火焰、光锥或半透明像会彻底消失；需透视后方透明体时改用 alpha 混合镀膜玻璃（`transmission: 0, transparent: true, opacity: ~0.24, depthWrite: false`，保留 `clearcoat/iridescence/sheen`）。
5. **真实薄透镜光学折射（双边界架构 + 共享 GLSL 单真源）**：
   - 严禁用 `MeshPhysicalMaterial.transmission`（仅屏幕空间 UV 偏移，无法产生过焦 180° 倒立）或 Stencil 盖色门户补丁（实像/斜视角必穿帮）伪造透镜成像；
   - **平面发光体/多深度遮挡场景（Mode A/C）**：采用**单 Pass WebGL2 反向瞳孔积分着色器**（`src/render/optics/analyticLensAperturePass.ts` + 纯领域 `src/domain/optics/pupilRayTrace.ts`），零离屏 `WebGLRenderTarget`、天然隔离外壳/支架且彻底消除实像盲区 $D=v$ 的背面剔除黑洞，原生支持多深度独立离焦、平行光焦斑与眼镜二次折射；光屏与透镜着色器必须共享同一份 GLSL 光源/遮挡片段（`sourceEmitterGlsl.ts`、`occluderGlsl.ts`），严禁跨着色器复制几何公式；
   - **任意 3D 实体几何折射（Mode B 球/锥/立方体）**：专用几何光学虚拟共轭相机 + Off-Axis Frustum（`thinLensCamera.ts` + `thinLensRefractionPass.ts` + `LAYER_OPTICAL_REFRACT` 白名单），严禁将其回流至 Mode A/C；多子通道 `renderer.clippingPlanes` 保持恒定数组长度防重编译；**Three.js 严格按 `camera.layers` 过滤光源，使用独立白名单 Layer 渲染受光网格时必须同步为场景内所有 `isLight` 对象启用该 Layer，否则折射体失去直接照明严重发黑**；3D 空中像穿孔淡出判定用精确 3D 射线–圆盘平面求交（禁止 2D NDC 近似）。
6. **高辨识度 3D 虚线边框禁依赖 `LineDashedMaterial`**：Windows/ANGLE 下 `THREE.Line` / `LineDashedMaterial` 锁死 1px，教室大屏下作为虚像/虚剪影轮廓几乎不可见（且缩放后会拉断步长）。需清晰可读的 3D 虚线环/虚线框一律改用**单 DrawCall 3D 丝带分段网格**（`BufferGeometry` 弧段/边段合并）；仅非关键辅助细线才可使用本地步长 `LineDashedMaterial`。

## 三、几何读取、跨平台渲染与教室核显优化
1. **读取/变换量化 GLB 顶点**：经 `@gltf-transform` 量化后的 `BufferAttribute` 可能是 `InterleavedBufferAttribute` 或 `normalized Int16` 缓冲，CPU 侧读取顶点严禁直接索引 `.array[i*3]`，必须用 `attr.getX(i)` / `getY(i)` / `getZ(i)`；**严禁对 `normalized` 整型属性直接调用 `BufferGeometry.translate()` / `applyMatrix4()`**（超 `[-1, 1]` 写回 `Int16Array` 会模 65536 溢出回绕导致网格撕裂内翻），确实需要平移时须先解包为 `Float32BufferAttribute`。
2. **Windows ANGLE 线宽锁 1px**：Windows 上 `THREE.Line` 恒为 1px；需要粗线条（光路、磁感线、导线）必须用 `TubeGeometry` / `CylinderGeometry` / 屏幕空间宽线或 2D Canvas 叠加。
3. **希沃 4K 核显预算红线**：
   - 严禁常开 `UnrealBloomPass` 或整屏透射重绘；
   - 像素渲染高度由 `qualityGovernor` 封顶（`balanced` 1080p / `high` 1440p），静态教具优先开启按需阴影更新（`shadowAutoUpdate: false`），仅在部件移动或参数变化时置 `shadowMap.needsUpdate = true`；
   - 2D Canvas 高频静态底图优先离屏缓存，避免每帧重绘复杂网格与阴影。
4. **Playwright 3D 截图防超时与真实 WebGL 像素不变量门禁**：
   - 持续重绘的 WebGL 画布上调用 `locator('canvas').screenshot()` 易卡死在稳定性等待，优先用 `page.screenshot({ clip: box, animations: 'disabled' })` 并启用 `page.emulateMedia({ reducedMotion: 'reduce' })` 防止连续微动效占满软件渲染主线程；**做帧变化哈希断言时必须裁剪至避开画布上悬浮 DOM 控件的中央纯 3D ROI**，防止按钮文字切换造成 WebGL 卡死仍绿灯的假阳性；
   - **严禁只靠 `console.error === []` + PNG 字节哈希不等充当 3D 光学/着色器回归测试**（着色器编译黑屏或成像上下倒置时该类测试仍绿灯）：E2E 必须同时拦截 `console.warn` 中的 `THREE.WebGLProgram|Shader Error|GL_INVALID|INVALID_OPERATION|CONTEXT_LOST`（排除截图导致的无害 `ReadPixels` 性能提示），并借助 `SceneDirector.setCameraPose` 确定性机位 + `createImageBitmap` 解码采样 ROI 的颜色/亮度/上下质心不变量；
   - **GLSL 静态契约防拆分盲区**：将着色器正文拆到纯常量模块后，静态守卫不得仅凭 `new ShaderMaterial(` 过滤文件，须覆盖纯着色器子目录与 `.tsx`，并采用括号平衡提取配置对象而非固定字符窗。

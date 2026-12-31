# 视觉阶梯、动作手感与 3D 棚拍质感规范

## 一、5 阶视觉表达阶梯（Visual Ladder）
同一课按认知递进组织视图，不把所有标注一次性堆在首帧：
1. **L1 真实器材（Realistic）**：还原真实外形、材质与比例，建立实物锚点；
2. **L2 透明/剖切（Cutaway）**：半透明外壳或局部剖切，暴露内部机构（线圈、电刷、换向器、晶格）；
3. **L3 不可见场与路径叠加（Explanatory）**：叠加磁感线、光束锥、有效电阻段、$\boldsymbol{B}/I/\boldsymbol{F}$ 矢量；
4. **L4 同步抽象对照（Schematic / Comparative）**：如 `src/render/rheostat-v3/RheostatQuad2D.tsx` 四格同源对比，最少文字直出规律；
5. **L5 局部聚焦与测量（Inspection）**：高对比大字读数、标尺刻度与按需展开的 `LessonNotesModal`。

## 二、动作来源三分法与减弱动效（Reduced Motion）
- **第一类：物理本体运动**（转子转动、电子漂移、光线实时重算）——100% 由物理方程/约束驱动，**严禁**用 CSS/UI 缓动冒充力学规律；
- **第二类：演示操作轨迹**（拖动滑片、移动蜡烛/光屏）——紧跟指针直拖，遵守物理行程与机构限位；
- **第三类：镜头与 UI 引导**（视角切换、部件高亮脉冲、弹窗显隐）——统一复用 `src/render/cameraMotionRig.ts` 的临界阻尼过渡（UI 过渡 `150–250 ms`）；
- **减弱动效**：消费 `src/runtime/reducedMotion.ts`；当系统开启 `prefers-reduced-motion` 时，跳过相机平滑过渡与装饰脉冲（直接切到目标态），但**不得**冻结用户主动触发的物理仿真演示。

## 三、色盲安全与高对比色板
- 统一消费 `src/design/tokens.ts` 的 `OKABE_ITO_VECTORS`、`heatIonRgb`、`divergingFieldRgb`；
- 颜色绝不作为唯一编码，必须叠加线型（实线/虚线）、箭头方向、文字标签或图例。

## 四、3D 棚拍质感与布光红线
1. **三点布光拉开体块**：压低 `AmbientLight`（`0.12–0.18`）与正面平补光，以偏侧暖主光 + 强冷色轮廓光（Rim Light）拉出倒角棱边与明暗体块层次；
2. **微表面与实验台**：复用 `src/render/studioLookDev.ts` 的 `createLabMicroSurfaceMaps`（烤漆/拉丝/砂铸铁/车床旋纹）、`createLabStudioTabletop` 与 `createPedagogicalVectorMaterial`；
3. **天体/球体场景与影棚 IBL 隔离**：地球/行星类场景压低 `scene.environmentIntensity`（如 `× 0.4`），由定向太阳主光驱动昼夜晨昏过渡，防止棚拍 HDRI 把暗面照平；
4. **悬空教具禁加浮空黑影**：无可见实验台/地面的悬空场景（如自由悬浮磁体、天体、空间场线），**严禁**放置 `createSoftShadowFloor` 或接触阴影平面，且将 `renderer.shadowMap.enabled` 与 `keyLight.castShadow` 设为 `false`；
5. **教学外观契约优先于工业写实惯性**：如初中教学蹄形磁体两极端面须与极性同色（红/蓝烤漆而非裸钢），斜视角复核须专门核查端面与背面；
6. **水平实验台掠射角 Fresnel 泛灰抑制**：正视低俯角镜头叠加正后方低位 `rimLight` 时，高粗糙度绝缘体桌面（`MeshStandardMaterial`）在掠射角会因 Schlick Fresnel 反射泛成平灰雾、吞没微纹理；暗棚水平实验台改用 `MeshPhysicalMaterial` 压低 `specularIntensity`（`0.20–0.25`）并抬高 `rimLight` 俯角，保住暗曜石质感；
7. **阴影渲染与投射档位同源判定及全路径脏标**：启用按需更新阴影（`shadowMap.autoUpdate = false`）时，宿主（`renderer.shadowMap.enabled` / `keyLight.castShadow`）与 Rig 侧（`obj.castShadow`）必须使用完全一致的画质档位判定（统一 `profile.onDemandShadows` / `tier !== 'safe'`）；且**不仅拖拽与 GLB 加载，凡滑块/预设/弹簧滑行（`railMotion`）改变投射体位置时均须触发 `markShadowsDirty()`**，防止旧阴影滞留成“幽灵残影”；
8. **金属各向异性（`anisotropy`）的 `TANGENT` 硬前置门禁**：不锈钢导杆、黄铜接线柱等机制金属仅在网格**确具 `TANGENT` 顶点属性**（`obj.geometry.hasAttribute('tangent')`）或程序化几何体上启用 `MeshPhysicalMaterial.anisotropy`；无切线量化 GLB（`withTANGENT=0`）严禁盲开 `anisotropy` 或原地 `computeTangents()`（防核显 NaN 噪点与 Int16 溢出撕裂），改用 `clearcoat + bumpMap/roughnessMap` 微表面方案；
9. **二级物理微动效与几何形变零 GC 铁律**：换向微火星、微尘等二级动态须初始化预分配复用；对轴向线性形变体（如晶状体增厚、凸透镜变焦厚度、弹簧伸缩）优先复用单份基准几何体并通过 `mesh.scale` 驱动（Three.js `normalMatrix` 自动逆转置保持精确法线），严禁高频交互中反复 `geometry.dispose() + new LatheGeometry`；
10. **石蜡/半透明体单 Pass 背光 SSS 与轻量化暗室丁达尔散射**：对蜡烛等具温润透光感的介质，采用 `transmission: 0` + `onBeforeCompile` 在 `#include <lights_fragment_end>` 注入视图相关背光散射项（零额外 Pass、零 `gl_FragColor`/`texture2D` 兼容 GLSL3 契约）；务必用 `#ifdef USE_MAP` 保护 `vMapUv`，通过 `userData` 共享物理厘米衰减与动态呼吸 uniform（`.clone()` 保留 GLB Cycles `aoMap.channel = 1` 时可自动同步）。暗室体积光微尘采用无哈希三维三角波干涉替代双 8 点 `sin` 晶格噪声，在核显上兼顾丝滑质感与填充率。
11. **微表面 `roughnessMap` 乘法标定与材质分层保护**：Three.js 实际粗糙度为 `mat.roughness * roughnessMap.g`；挂载 `createLabMicroSurfaceMaps` 等已含真实物理区间的粗糙度贴图时，**必须同步置 `mat.roughness = 1.0`**（否则黑阳极铝/铸铁/黄铜被双重压低 2–5 倍变成湿漆镜面）；同时须按材质意图跳过抛光镜面镀铬（`roughness <= 0.12`）与高哑光塑料/滚花旋钮（`roughness >= 0.42`），仅在属性真实变更时置 `needsUpdate = true`；`ExtrudeGeometry` 原始厘米 UV 须按合理周期（如 `1/12 cm`）缩放后再叠微纹理，防低角掠射摩尔纹。

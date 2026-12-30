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
7. **阴影渲染与投射档位同源判定**：启用按需更新阴影（`shadowMap.autoUpdate = false`）时，宿主（`renderer.shadowMap.enabled` / `keyLight.castShadow`）与 Rig 侧（`obj.castShadow`）必须使用完全一致的画质档位判定（如统一 `tier !== 'safe'`），严禁一端在 `balanced` 开启、另一端写死 `tier === 'high'` 导致空跑阴影贴图却无实际投影。

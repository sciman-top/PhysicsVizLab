# 开源/免费专业 3D 美术资产库与工业级 PBR 生产管线（PhysicsVizLab 沉淀指南）

> **核心经验**：决定 3D 教学课件是否“栩栩如生”的，**80% 是高精度美术资产与多通道贴图，20% 才是实时渲染引擎**。切忌用纯代码硬拼复杂有机体（如人手）或直接套用 VR 占位低模，也无需为了画质放弃 Three.js 的离线单 HTML 轻量优势；正确做法是建立**“合规开源底模 → Blender 烘焙 LookDev → glTF-Transform 压缩校验 → Three.js PBR/SSS 渲染”**的成熟工业管线。

---

## 一、精选开源 / 免费专业 3D 资产库（已核实许可）

| 类别 | 资产库 / 项目 | 许可协议 | 适用场景与核心优势 |
| :--- | :--- | :--- | :--- |
| **写实人体 / 人手** | **MPFB2 / MakeHuman** (`github.com/makehumancommunity/mpfb2`) | 插件源码 GPLv3（`LICENSE.CODE.md`，本仓未引入），**底模/骨骼/权重/官方皮肤贴图全部 CC0-1.0**（`LICENSE.ASSETS.md`；2026-12-24 核对原文，本仓固定上游提交 `30c159e`） | 行业标准 `hm08`（`base.obj`）四边面解剖底模，自带完整指甲、指节、鱼际肌、手腕前臂过渡，以及 `g joint-*` 精确关节定位盒与 21+ 骨骼官方权重（`rig.default.json` + `weights.default.json`）。 |
| **写实人手扫描** | **Sketchfab**（筛选 `Downloadable` + `CC0` / `CC-BY`） | CC0 / CC-BY（逐件核实） | 高精度摄影测量真人扫描手、自然物体与科学仪器扫描件；入库前须在 `*.source.json` 与 `REUSE.toml` 登记许可与署名。 |
| **角色拓扑范本** | **Blender Studio 角色库** (`studio.blender.org/characters/`) | CC-BY（`studio.blender.org/remixing/`；站内逐资产显示许可片段，入库前逐件核对） | 开源动画电影的完整绑定角色，可作拓扑与布线参考；使用须署名 Blender Foundation（2026-12-24 核对；"CC0"与"角色基础网格"页面未找到出处，已删）。 |
| **影棚 HDRI & 道具** | **Poly Haven** (`polyhaven.com`) | **全站 CC0-1.0** | 业内公认最高质量的免费影棚 HDRI（驱动 Three.js `scene.environment` 真实反射，本仓 `src/assets/studio-512.hdr` 即属此类）及扫描级金属/木器/实验道具。 |
| **多通道 PBR 贴图** | **ambientCG** (`ambientcg.com`) | **全站 CC0-1.0** | 2,000+ 套扫描级全通道 PBR 材质（`Color / Normal / Roughness / AO / Displacement`），适合皮肤微纹、拉丝金属、铸铁、酚醛树脂与陶瓷釉面。 |
| **有机/工业细纹** | **3DTextures.me** (`3dtextures.me`) | **CC0-1.0** | 丰富的细粒度有机皮肤与工业表面贴图，适合叠加毛孔/皮纹法线细节。 |

> **合规红线**：任何外部 3D 资产或贴图入库前，必须确认具备明确开源/公有领域许可（优先 **CC0-1.0**、**MIT**，其次 **CC-BY**），并在对应 `assets/models/<slug>/<slug>.source.json` 的 `thirdPartyAssets` 字段登记来源与协议；严禁引入禁止二次分发 3D 网格的免费试用扫描件（如 3D Scan Store 个人试用扫描资产）或来源不明的网络衍生模型。

---

## 二、PhysicsVizLab 四段式开源工业级 3D 生产管线

### 第 1 段：资产提取与骨架校准（以 MakeHuman/MPFB2 CC0 人手为例）
- 脚本范例：[extract_mpfb2_right_hand.py](../../../tools/blender/extract_mpfb2_right_hand.py)
- 关键纪律：
  1. 解析 `base.obj` 时**只保留 `g body` 皮肤网格**，过滤 `g helper-tights` 与 `g joint-*` 辅助定位盒；
  2. 骨骼 `head/tail` 直接由 `g joint-*` 定位盒质心计算，保证 **0.000mm 解剖关节对齐**；
  3. **截断肢体纯四边面圆角封口与无接缝 UV 铁律**：
     - 截取局部肢体前须先将跨截断面骨骼权重向内折叠归并（如 `lowerarm01.R` 权重并入 `lowerarm02.R`），再从指尖种子做连通域轴向洪水截取，杜绝按单骨骼阈值删面造成不对称锯齿切口；
     - 沿原生闭合四边面环（22 顶点）正交找平后，采用 **4 环同心圆角倒角 + 长轴对齐全四边面网格封口（`0` 三角面、`0` 多边面、零极点抽皱）**；
     - **必须在 `Subsurf` 细分前即对倒角环与封盖面赋予独立非退化圆盘 UV 岛**（严禁留 `(0,0)` 退化 UV，否则 Catmull-Clark 细分会在切口过渡环上与手腕皮肤 UV 插值出环形色带），且法线烘焙须**先对连续高度场 `np.gradient()` 求导、再乘以 UV 岛占据遮罩 `occ_det`**（严禁先乘遮罩再求导产生岛界法线悬崖）；
  4. 绑定 `Armature` 时开启 `use_deform_preserve_volume = True`（Dual-Quaternion 蒙皮），配合克制的 `CorrectiveSmooth(factor≈0.34, iterations=3)` 保留自然指节骨感。

### 第 2 段：Blender 4.5 骨骼摆姿、立体甲沟与独立角质甲片、三维色团与厚度光追烘焙
- 脚本范例：[build_solenoid_ampere.py](../../../tools/blender/build_solenoid_ampere.py)
- 关键纪律：
  1. **绝不镜像左手充当右手**：通过正交基旋转矩阵并校验 `det(R) == +1.0`；
  2. **最终细分层上逐节顺序贴合求解 + 协调修长手模比例**：在最终 `CorrectiveSmooth + Subsurf(2)` 表面上从近节到远节逐节求解（掌心对准圆筒赤道背面、掌指关节落于后上方肩部以便四指中段与末段均完整舒展于正面），输出 `hand-contact-verification.json` 量化回执（全工况皮肤与立体指甲 0 穿模 + `p10` 贴合上限）。调整指节修长度时须设 `bone.inherit_scale = 'NONE'` 后再缩放局部骨轴 `scale.y` 并保持近/中/末三节比例匀称，杜绝弯曲剪切畸变；
  3. **雕刻凹陷甲床窝与包覆甲沟肉褶 + 独立双曲率立体角质甲板（禁共面分色贴花与铲状翘边）**：
     - 通过**左右侧甲沟二面角对称匹配（`>28°` 外甲沟夹持 `<24°` 平缓内四边面列）**自动定位全部五指（含绕骨轴旋转约 `75°–80°` 的拇指）原生 4 列甲床中线，精确保存每指真实静态背侧法线 `rest_dorsal_by_finger` 并在立甲时以指骨向外径向量校验（严禁用固定掌法向 `-e_palm` 猜测拇指背侧导致拇指指甲偏出甲床）；皮肤底模保持单一皮肤材质（`material_index = 0`），在 `Subsurf` 前将甲床四边面向内下压成真实**凹陷甲床窝（Nail Bed Pocket）**，并将近端甘皮（Cuticle）与左右侧甲沟（Paronychium）边缘微隆起加柔和折痕（`crease ≈ 0.30`），远端指尖敞开不加折痕；
     - 在最终摆姿表面上构建独立刚性立体薄壳 `RightHand_Nails_Mesh`（不被 `CorrectiveSmooth` 拉弯）：近端斜插进甘皮肉褶下、两侧嵌入侧甲沟、主体具纯 `C2` 连续横向 C 弧与纵向微拱，远端修剪为贴合指腹弧度的**自然圆润椭圆窄游离缘**，并对立体游离缘加 `set_smooth_with_sharp_edges(angle_deg=42.0)` 防止底面法线拉黑顶面边缘（杜绝方角法式白带、侧角上翘与底缘黑线），配红润珊瑚玫瑰甲床与淡雅小月牙 `512×512` 贴图；
  4. **单手高密度 UV 重排 + 全三维连续生物色团真皮合成（禁 290px 全身低清图重采样放大）**：
     - 全身 `2K` 贴图中单只手仅占 `~290×360 px` 且指尖带死白涂绘指甲，直接重采样放大必出模糊色块与“橡皮指套”硬边；
     - 正确做法：分岛重排单手填满 `>84%` `UVMap`，直接在连续三维解剖坐标上按**暖蜜桃黑色素底色（抵消冷蓝 IBL 泛灰）+ 掌背自然分界线（Palmar-Dorsal Demarcation）+ 指尖/指腹/指节/甲周甘皮充血红晕 + 握持指段背侧微张力泛白 + 三维多频毛细血管微斑驳**合成 `2048×2048` 零接缝细腻真皮 Albedo；
  5. **Cycles 双遮挡光追 AO + 内向圆锥射线穿透厚度图（Thickness Map）**：
     - **ORM（`1024×1024` Linear）**：`R = 含立体指甲与线圈遮挡的 Cycles 光追 AO`（自动投射甲沟与游离缘接触阴影）、`G = 双层皮脂柔滑微粗糙度（0.35–0.65）`、`B = 0`；
     - **Normal（`1024×1024` Linear, OpenGL +Y）**：细密微皮丘（`cells_n ≈ 280/460`）与柔和椭圆指节横纹/三大掌纹，保持**宏观凝脂平整、微距打散塑料镜面高光**（严禁高强度粗糙砂纸噪点）；
     - **SSS 穿透厚度与充血图（`512×512`）**：由 5 射线内向圆锥 `obj.ray_cast()` + 3 轮网格邻接平滑测算真实三维组织薄度（`R = 薄度 Translucency`, `G = 充血度 Perfusion`），接入 `Principled BSDF -> Sheen Tint`（以标准 `KHR_materials_sheen` 导出，确保 Khronos `gltf-validator` **0 err / 0 warn**）；
  6. **Blender 4.5 API 与脚本防坑**：同一网格连续 `color_attributes.new(...)` / `uv_layers.new(...)` 会重分配底层 `CustomData` 使旧引用失效，须全部创建后再按名称索引；后台跑脚本必加 `--python-exit-code 1`；单课优化直接调 `node tools/models/optimize-glb.mjs <glb> --write`；
  7. **指背贴合方向线防射穿窗口与外露指甲中心收口规范**：
     - 表面贴合射线 `ray_cast` 须同时对皮肤与 `RightHand_Nails_Mesh` 取最外层命中，并设紧致有向投影窗口（如 `proj ∈ [-0.03, +0.34]`），既完整覆盖较厚的近节指骨背侧，又物理阻断指尖擦边射线射穿线圈打到掌心/手腕产生跨场飞线；
     - 方向线轨迹自**指根（掌指关节 MCP 背脊）**起，末节指背**箭头尖直接锚定每根手指外露三维指甲的视觉正中心**（甲片参数 `u = 0.50`、纵向扣除藏于甘皮褶皱下的近端 `~18%` 后取 `v ≈ 0.62–0.66`），轨迹管径在末节箭头尾槽内部渐缩收束，**箭头尖前方严禁留出多余探出线段**，保持指甲下半部微笑线与立体游离缘清爽无遮挡。

### 第 3 段：glTF-Transform 自动化瘦身与校验（保 `file://` 离线兼容）
- 统一入口：`node tools/blender/run-model.mjs --scene <slug> --optimize`（全量并行脏工作区下改用单目标 `node tools/models/optimize-glb.mjs <glb> --write`）
- 自动串接 `dedup + weld + quantize + prune + EXT_texture_webp`（ORM 与 Normal 通道自动无损 WebP，Albedo q=90 WebP），自动回写 `scene.json` 的 `sizeBytes` / `sha256` 并通过 `gltf-validator` 严格校验。
- **离线单 HTML 避坑**：单文件离线交付（`file://` 零外网请求）**避免引入依赖外部 WASM 解码器的 Draco / KTX2**，采用标准量化 + 内嵌 WebP 即可兼顾高压缩比与 100% 离线秒开。

### 第 4 段：Three.js 单 Pass 预积分皮肤散射（Pre-Integrated SSS）、厚度逆光透射与微距审片
- 共享原语真源：`src/render/studioLookDev.ts`（`createPreIntegratedSkinLut`、`enhanceRealisticSkinMaterial`、`enhanceRealisticNailMaterial`，由 `src/render/studioLookDev.test.ts` 锁死能量守恒与核显安全不变量；场景接入范例见 [SolenoidAmpere3DCanvas.tsx](../../../src/render/SolenoidAmpere3DCanvas.tsx)）
- 关键配置：
  1. **人像级暖润三点光 + 离线 CC0 影棚 HDRI**：配合 `src/assets/studio-512.hdr`（ADR-063），主光采用暖白日光、压低冷蓝补光并配置微暖轮廓逆光激发手指边缘透红，阴影采用 Three.js r187 标准 `PCFShadowMap`（避免已废弃的 `PCFSoftShadowMap` 控制台告警），杜绝高强度冷光在 `AgXToneMapping` 下将皮肤去饱和冲成灰白塑料；
  2. **单 Pass 能量守恒预积分皮肤 LUT + 硬件偏导曲率 + 厚度逆光透射（课室 4K 核显友好）**：
     - 严禁对整只手开启 `MeshPhysicalMaterial.transmission > 0`（会触发全场景 `transmissionRenderTarget` 二次重绘，双视口对比开销翻倍）或多 Pass 屏幕空间 SSSS；
     - 正确做法：调用共享 `createPreIntegratedSkinLut(64)` 生成能量守恒三通道真皮扩散积分表（正面 `cosθ = 1` 收敛至 `≤ 1.0` 绝不过曝，明暗交界带红光柔滑包裹），由 `enhanceRealisticSkinMaterial` 在 `RE_Direct_Physical` 中用 WebGL2 `length(fwidth(geometryNormal)) / length(fwidth(geometryPosition))` 实时求逐像素三维曲率查表，并自动提取 `sheenColorMap` 承载的光追薄度图叠加逆光血红蛋白透射；组件卸载时显式 `dispose()` 共享 LUT 与提取的厚度纹理集合；
  3. **独立立体角质指甲与多机位微距审片门禁**：调用共享 `enhanceRealisticNailMaterial` 配置指甲 `IOR 1.50`、`clearcoat = 0.82`、`clearcoatRoughness = 0.085` 与甲床玫瑰暖红散射；每次改动除 `1080p` 全景图外，必须实机截取**正面指甲微距、侧面甲沟厚度、后下拇指+前臂断口、手背指根与指尖仰视**多机位特写逐张审片通过后方可收口。

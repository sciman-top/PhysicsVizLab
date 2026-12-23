# 物理 PBR 材质标准与 Blender 实验室通用资产库规范

本参考文档吸收 **`physicallybased.info`**、**Khronos glTF 2.0 Asset Creation Guidelines** 与 **Blender Studio Asset Pipeline** 最佳实践，作为 `blender-physics-studio` 技能的按需加载细则。

---

## 一、跨引擎唯一 PBR 材质真源

- **单一真源**：`src/design/physicalMaterials.json`
- **Three.js 消费入口**：`src/design/materials.ts` → `src/render/studioLookDev.ts`
- **Blender 4.x+ 消费入口**：`tools/blender/pbr_materials.py`（`create_principled_material(bpy, material_id)`）

### 硬性材质红线
1. **严禁手写第二套 PBR 魔数**：新建教具优先从注册表按 ID 读取（共 15 套：`brass`、`copper`、`steel-rod`、`cast-iron`、`nichrome`、`graphite`、`porcelain`、`lab-bench`、`bakelite`、`optical-glass`、`flint-glass`、`water`、`paraffin-wax`、`magnet-north`、`magnet-south`）。
2. **本仓不透明电介质反照率策略**：不透明电介质漫反射通道 sRGB 不得超过 `0.94`（禁止 `#ffffff` 死白），这是本仓表现策略而非所有材质的普适物理常数；AgX 是色调映射/视图变换，跨引擎外观仍需同灯光和曝光对照。
3. **OpenPBR 光学折射、色散与次表面散射（ADR-056）**：
   - 冕牌玻璃 BK7（`optical-glass`，凸透镜）：`IOR = 1.517`，阿贝数 $V_d = 64.17 \Rightarrow$ `dispersion = 0.31`（Khronos `KHR_materials_dispersion = 20 / V_d`）；
   - 重火石玻璃 SF11（`flint-glass`，色散三棱镜）：`IOR = 1.785`，阿贝数 $V_d = 25.76 \Rightarrow$ `dispersion = 0.78`；
   - 纯水 20 °C（`water`）：`IOR = 1.333`，`dispersion = 0.36`；
   - 实验石蜡（`paraffin-wax`，光学蜡烛/相变）：`subsurfaceWeight = 0.65`（Blender 4.5 自动接 `Subsurface Weight` + `Subsurface Scale = 0.008`）。
4. **物理热辐射与色温**：表现真实炽热钨丝或火焰辐射时，在 Cycles/EEVEE 节点树中使用 `ShaderNodeBlackbody` 驱动真实开尔文色温；若仅作教学定性热图（如焦耳功率），必须与物理黑体色温语义隔离并在画面角标声明。
5. **ORM 贴图打包**：若为复杂教具接入纹理贴图，保持 glTF 2.0 标准 `R=Occlusion / G=Roughness / B=Metallic`，法线贴图严格设为 `Non-Color` 且遵循 OpenGL Y+ 约定。

---

## 二、Blender 实验室通用资产库（Asset / Shot 分离）

遵循 Blender Studio “母件库与镜头文件严格隔离”原则，通用教具沉淀在 `assets/library/`：

- 资产包：`assets/library/lab_kit.blend`
- 分类索引：`assets/library/blender_assets.cats.txt`（`Materials` / `Studio` / `Apparatus` / `Rigs`）
- 机器校验清单：`assets/library/lab_kit.source.json`

### 常用命令
```powershell
corepack pnpm build:lab-library     # 用仓内 Blender 4.5.9 重建母件库与 SHA-256 清单
corepack pnpm validate:lab-library  # 校验 SHA-256、分类 UUID、全 OpenPBR 字段同步、GN 参数化母件、100% UV、零平滑 n-gon 与落地 z=0
corepack pnpm lookdev:lab-library   # 渲染 1080p 棚拍预览图至 _external/lookdev/lab-kit-preview.png 供肉眼复核
```

### 已入库标准母件集合（共 11 套，公制 1:1 尺度）
- `Studio/`：`PVL_Studio_SoftboxRig`（哑光实验台面 + 三点柔光棚）
- `Apparatus/`：`PVL_Apparatus_BindingPost`（铜接线柱）、`PVL_Apparatus_UniversalBase`（通用底座）、`PVL_Apparatus_ConvexLens`（BK7 凸透镜与支架）、`PVL_Apparatus_MeterBody`（倾斜表盘电表壳体）、`PVL_Apparatus_KnifeSwitch`（单刀单掷刀闸开关）、`PVL_Apparatus_BatteryHolder`（双节干电池盒）、`PVL_Apparatus_OpticalRail`（600 mm 双杆光具座与滑座）
- `Rigs/`（**Blender 4.5 Geometry Nodes 参数化可变形母件**）：`PVL_Rig_VectorArrow`（伸长杆身不拉伸箭头的 3D 物理矢量箭头）、`PVL_Rig_HelicalSpring`（拉伸保持线径不变的胡克定律螺旋弹簧）、`PVL_Rig_CatenaryLead`（带真实重力垂坠弧度的实验跨接导线）

### 在新课题脚本中非破坏式链接（Link）通用母件
```python
from pathlib import Path
import bpy

LIB_BLEND = Path("assets/library/lab_kit.blend").resolve()

def link_lab_collection(collection_name: str, instance_name: str, location=(0.0, 0.0, 0.0)):
    with bpy.data.libraries.load(str(LIB_BLEND), link=True) as (data_from, data_to):
        if collection_name not in data_from.collections:
            raise KeyError(f"Asset collection not found: {collection_name}")
        data_to.collections = [collection_name]
    inst = bpy.data.objects.new(instance_name, None)
    inst.instance_type = "COLLECTION"
    inst.instance_collection = data_to.collections[0]
    inst.location = location
    bpy.context.scene.collection.objects.link(inst)
    return inst
```

### 新增母件入库准入标准
1. 严格使用 **1 Blender unit = 1 meter** 真实公制尺度，教具底部严格贴地 `minZ = 0.0`；
2. 所有硬棱边必须带微倒角（烤漆金属教具优先使用 ≥5 段圆角截面 + 两段端面微弧倒角，金属铭牌框配四角微沉头铆钉，极性端面材质直接与本体极性材质同源），100% 网格基元必须带 `UVMap`，圆柱平端面 n-gon 保持 flat 着色防高光枕形畸变；
3. 材质必须来自 `pbr_materials.py`（不透明实体自动开启单面裁剪，透射光学件自动接入 `KHR_materials_volume` 厚度），并在 `validate-lab-library.mjs` 补齐必填集合校验；
4. 新 3D 课题的 GLB 校验以 `scene.json` 的 `assets[]`（精确 `sizeBytes`、`sha256`）与 `modelSpec` 稳定节点为声明，由 `tools/models/validate-models.mjs` 统一执行（ADR-057）；只有课题专属间隙与拓扑断言才另写脚本。

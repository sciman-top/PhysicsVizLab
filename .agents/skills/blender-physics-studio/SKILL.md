---
name: blender-physics-studio
description: >-
  Use when building or upgrading 3D apparatus GLB models, PBR materials/lookdev,
  tools/blender/build_*.py scripts, or assets/library/lab_kit.blend (3D
  教具建模、外观质感升级、OpenPBR 材质与母件库). Not for 2D diagrams or web UI.
---

# PhysicsVizLab Blender 4.x+ 参数化 3D 教具与母件库工作流

本技能固化 Blender 4.2+/4.5 LTS `bpy` 现代 API、跨引擎 OpenPBR 材质真源、公制母件库复用、光追 AO 烘焙与 `quantize + EXT_texture_webp` 出厂流程。

> **按需加载参考（Progressive Disclosure）**：
> - 跨引擎 PBR 材质真源、`lab_kit.blend` 链接、数据贴图色彩空间/法线方向、装配贴合与导出验证：阅读 [pbr-and-asset-library.md](./references/pbr-and-asset-library.md)；
> - 写实人体/人手、CC0 开源 3D 资产选型、Cycles 烘焙与 Three.js 预积分皮肤 SSS 管线：阅读 [open-3d-assets-and-industrial-pipeline.md](./references/open-3d-assets-and-industrial-pipeline.md)；
> - 如遇动力学运动真实性争议，可用外部只读工具 Tracker（GPL-3.0）实拍标定对照，不引入代码。

---

## 一、Blender 4.2+ / 4.5 LTS 现代 `bpy` 硬性红线

1. **Principled BSDF 4.x 接口**：`Specular IOR Level`（非 `Specular`）、`Subsurface Weight` + `Subsurface Scale`、`Coat Weight` / `Coat Roughness`（非 `Clearcoat`）、`Transmission Weight`。
2. **色彩管理**：统一 `scene.view_settings.view_transform = 'AgX'`（Three.js 侧配 `AgXToneMapping`）。
3. **坐标系映射与 BMesh**：
   - glTF/GLB 自动转换 `(x, y, z)_three ↔ (x, -z, y)_blender`；
   - 与前端共享的接触点、绕线方程、底座高度统一写入 `assets/models/<slug>/<slug>.source.json`，严禁前端硬编码第二套魔数；
   - 临时网格一律 `bmesh.new()`（禁 `bmesh.types.BMesh()`）。

---

## 二、正式 3D 教具建模与资产复用（`tools/blender/build_<slug>.py`）

1. **复用材质真源与母件库**：
   - 经 `tools/blender/pbr_materials.py`（`create_principled_material(bpy, material_id)`）直接消费 `src/design/physicalMaterials.json`；带贴图载体条目不接线 IOR/涂层/体积/次表面，写非默认值直接 fail-closed；
   - 新课优先通过 `bpy.data.libraries.load(lab_kit.blend, link=True)` 链接 `assets/library/lab_kit.blend` 公制母件与 Geometry Nodes Rig（`PVL_Rig_VectorArrow` / `PVL_Rig_HelicalSpring` / `PVL_Rig_CatenaryLead`）；
   - 凡涉及 3D 人手/皮肤/握持器物，先读 [open-3d-assets-and-industrial-pipeline.md](./references/open-3d-assets-and-industrial-pipeline.md)，复用 `src/render/studioLookDev.ts` 预积分皮肤 SSS 与暖润三点光。
2. **几何质量、光追 AO 烘焙与稳定节点合同**：
   - 输出至正式路径 `assets/models/<slug>/{<slug>.blend, <slug>.glb, <slug>.source.json}`；
   - 硬棱边加微倒角；平滑着色圆柱/管状件若有平端盖或拼接端，必对端盖边界执行 `bmesh.ops.split_edges`（独立延长管段用多环渐缩且内端不封盖）；100% 网格具合法 `TEXCOORD_0`；
   - 静止机械装配体优先调用 `tools/blender/mesh_polish.py` 的 `bake_static_ao_atlas()` 将 Cycles 1K 接触/缝隙 AO 烘焙至 `AO_UV`（`TEXCOORD_1`，隐藏运动件防死影，并自动为共享材质动态件克隆 `*_Dynamic` 隔离材质防导出器退化至 `TEXCOORD_0`）；
   - 电刷-换向器、绝缘套筒-转轴等接触面保留微过盈贴合（`0.001–0.003`）抵消倒角缝隙；可动软导线须具全周期避障路径与回归测试；
   - 按运行时显隐边界划分父节点，在 `*.source.json` 声明 `stableNodeNames`、`attributionMaterials` 与 `nameplateSources`。
3. **原生署名、无损导出与自动优化校验**：
   - 版权字符串唯一读取 `src/design/attribution.json` 写入 GLB `asset.copyright`；主视面融入可见铭牌与 ORM 蚀刻贴图（`corepack pnpm nameplates:build` 默认只比对不覆盖，确认采纳才 `--write`，ADR-072）；
   - Blender 导出统一 `export_image_format="AUTO"` 保无损中间态，由后续 `optimize:models` 执行 ORM 无损 WebP + albedo q=90 WebP；
   - 细长螺旋线/弹簧截面控制在 `bevel_resolution=2`（八边形平滑着色）与 `~24 samples/turn`；
   - 统一入口命令：
     ```powershell
     corepack pnpm build:models          # 重建全部 5 套 3D 教具 + 优化 + 自动同步 scene.json + 全量校验
     node tools/blender/run-model.mjs --scene <slug> --optimize  # 单课重建优化
     corepack pnpm validate:models       # Khronos 0 err/0 warn + 节点 + 版权 + SHA-256 校验
     corepack pnpm validate:lab-library  # 改动 lab_kit.blend 或 physicalMaterials.json 时执行
     ```

---

## 三、视觉验收与备份纪律
- 发版或重大视觉改动后，执行 `corepack pnpm build:deliverables && corepack pnpm verify:attribution`，肉眼复核 `_external/attribution-shots/<slug>-1080p-hidden-dom.png`（完整落入 16:9 安全框、铭牌清晰、WebP/量化后无色偏锯齿）；
- `optimize-glb.mjs` 写入前自动备份旧 GLB 至 `_external/versions/models/`；绝不改动 `references/` 只读原始资料。

---
name: blender-physics-studio
description: >-
  Use when writing or iterating Blender 4.2+/4.5 LTS Python (bpy) scripts
  (tools/blender/build_*.py) for parametric 3D GLB apparatus or
  assets/library/lab_kit.blend (Blender 参数化 3D 教具建模、PBR 材质与母件库). Not for 2D
  diagrams or web UI.
---

# PhysicsVizLab Blender 4.x+ 参数化 3D 教具与母件库工作流（ADR-057 / ADR-059 终态版）

本技能固化 Blender 4.2+/4.5 LTS `bpy` 现代 API 约束、跨引擎 OpenPBR 材质真源、通用实验室母件库复用与 `quantize + EXT_texture_webp` 瘦身出厂流程，杜绝混用废弃 API 或导出臃肿未压缩 GLB。

> **按需加载参考（Progressive Disclosure）**：
> - 涉及跨引擎 PBR 材质真源（`src/design/physicalMaterials.json` / `tools/blender/pbr_materials.py`）、Khronos glTF 2.0 尺度规范或 `assets/library/lab_kit.blend` 链接复用时，先阅读 [物理 PBR 材质标准与实验室通用资产库规范](./references/pbr-and-asset-library.md)。
> - 涉及装配陷阱与连接校验、发光面 lookdev、数据贴图色彩空间/法线方向或 GLB 导出验证回执（`export-verification.json`）时，先阅读 [社区装配、贴图色彩空间与导出验证纪律](./references/assembly-pbr-and-export-verification.md)。
> - 涉及运动真实性争议、动力学参数标定或“动得像不像真”的验收时，先阅读 [运动真实性标定工作流（Tracker 实拍对照）](./references/motion-truth-calibration.md)。
> - 涉及写实人体/人手、高精度开源/免费 CC0 3D 资产选型、Blender Cycles 多通道 PBR 烘焙与 Three.js 写实皮肤 SSS/影棚 HDRI 工业管线时，先阅读 [开源/免费专业 3D 美术资产库与工业级 PBR 生产管线](./references/open-3d-assets-and-industrial-pipeline.md)。

---

## 一、Blender 4.2+ / 4.5 LTS 现代 `bpy` 硬性红线

1. **Principled BSDF 4.x 接口**：
   - `Specular IOR Level`（不再是 `Specular`）；
   - `Subsurface Weight` + `Subsurface Scale`；
   - `Coat Weight` / `Coat Roughness`（不再是 `Clearcoat`）；
   - `Transmission Weight`。
2. **色彩管理**：统一 `scene.view_settings.view_transform = 'AgX'`（Three.js 使用 `AgXToneMapping`；两者不是像素一致保证，须核对曝光、灯光和色彩管理）。
3. **坐标系映射与 BMesh**：
   - glTF/GLB 自动转换 `(x, y, z)_three ↔ (x, -z, y)_blender`；
   - 与前端共享的接触点、绕线方程、底座高度统一写入 `assets/models/<slug>/<slug>.source.json`，严禁在前端再硬编码第二套魔数；
   - 临时网格使用 `bmesh.new()`（严禁 `bmesh.types.BMesh()`）。

---

## 二、正式 3D 教具建模与资产复用规范（`tools/blender/build_<slug>.py`）

1. **强制复用母件库与共享材质真源（新课默认）**：
   - **存量边界**：`build_rheostat_v3.py` 与 `build_dc_motor.py` 仍使用专用几何，未迁移至共享母件库；库校验通过不代表存量模型已采用。几何迁移须保留专项拓扑、节点和外观基线，并完成可辨认的前后视觉对照；不可仅为统一形式批量替换。材质已全部由注册表驱动：标量材质见 ADR-064，带贴图载体（陶瓷釉面 AO/ORM、涂漆铸铁 MR、两件铭牌）见 ADR-066。
   - 通过 `tools/blender/pbr_materials.py`（`create_principled_material(bpy, material_id)`）直接消费 `src/design/physicalMaterials.json` 中的 OpenPBR 物理材质（15 套标量材质 + 4 套带贴图载体条目）。载体条目用 `textures` 声明 albedo/ORM 的仓库路径或程序生成器、色彩空间与图像名，用 `baseColorLinear`/`doubleSided` 钉住导出因子；载体路径不接线 IOR/涂层/体积/次表面，条目写了非默认值会直接报错；
   - 通过 `bpy.data.libraries.load(lab_kit.blend, link=True)` 链接 `assets/library/lab_kit.blend` 中的公制底座、接线柱、开关、光学导轨与 Geometry Nodes 参数化 Rig（`PVL_Rig_VectorArrow` / `PVL_Rig_HelicalSpring` / `PVL_Rig_CatenaryLead`）。
   - **角色/皮肤/人手/光照强制复用**：凡涉及 3D 角色、人手、皮肤或握持物体，动工前必须阅读 [open-3d-assets-and-industrial-pipeline.md](./references/open-3d-assets-and-industrial-pipeline.md)，直接复用 `src/render/studioLookDev.ts` 的 `createPreIntegratedSkinLut`、`enhanceRealisticSkinMaterial`、`upgradeStudioEnvironment` 与暖润人像三点光（压低冷环境光、配微暖轮廓逆光），握持手部骨骼须与所持器物轴向刚性联动并经多角度实时渲染审片。
2. **正式输出路径与稳定节点合同**：
   - 输出至正式路径 `assets/models/<slug>/{<slug>.blend, <slug>.glb, <slug>.source.json}`（不再使用旧 `candidates/` 目录）；
   - 所有硬棱边部件加微倒角；平滑着色管状/圆柱件若有平端盖或需与其他段无缝对接，必须对端盖边界执行 `bmesh.ops.split_edges` 防止端盖法线污染柱面着色；100% 网格具备合法 `TEXCOORD_0`；按运行时显隐边界严格划分父节点，并在 `*.source.json` 声明 `stableNodeNames`、`attributionMaterials` 与 `nameplateSources`。
   - **机械贴合、管段法线与动态避障**：电刷-换向器、绝缘套筒-转轴/半环等接触面应保留微过盈贴合（如 `0.001–0.003`）以抵消 `bevel` 倒角缝隙；独立延长管段须使用多环渐缩且内端不封盖，避免端盖法线污染平滑着色产生明暗色差；可动外接软导线在全周期旋转下须具备空间避障路径与回归测试兜底（参考 `computeSafeFlexWirePath`）。
3. **精简原生署名与无损中间导出（ADR-057 / ADR-059）**：
   - 版权字符串唯一读取 `src/design/attribution.json`，通过 `export_copyright` 写入 GLB `asset.copyright`；
   - 教具主视面融入可见铭牌与配对 ORM 蚀刻贴图（缺失即 fail-closed 报错）。贴图已受版本控制，以已提交版本为权威；`corepack pnpm nameplates:build` 默认只比对不覆盖（与已提交贴图不一致时落到 `_external/nameplates-staging/` 并报错），确认采纳新渲染才加 `--write`（ADR-072）；
   - Blender 导出统一设 `export_image_format="AUTO"`（保留无损 PNG 中间态，严禁在 Blender 阶段直接有损转 WebP 以免跳过后续 ORM 无损 WebP 保护；不再调用已归档的 `gltf_xmp_helper.py` 或 DCT 盲水印）。
4. **体积瘦身与统一自动校验**：
   - 细长螺旋线/弹簧截面控制在 `bevel_resolution=2`（八边形平滑着色）与 `~24 samples/turn`，避免单网格吞掉 50%+ 总面数；
   - 优先通过统一入口 `corepack pnpm build:models`（或单课 `node tools/blender/run-model.mjs --scene <slug> --optimize`）经共享 `tools/blender/resolve-blender.mjs` 调用便携版 Blender 4.5 LTS 建模，并自动串接 `corepack pnpm optimize:models`（`dedup + weld + quantize + prune + EXT_texture_webp`，ORM 通道自动无损 WebP，albedo q=90 WebP，自动回写对应 `scene.json` 的 `sizeBytes` 与 `sha256`）与 `corepack pnpm validate:models`：
     ```powershell
     corepack pnpm build:models          # 重建全部 3D 教具 + 优化 + 自动同步 scene.json + 全量校验
     corepack pnpm validate:models       # 自动校验所有 scene.json 声明的 GLB（Khronos 0 err / 0 warn + 节点 + 版权）
     corepack pnpm validate:lab-library  # 若改动了 lab_kit.blend 或 physicalMaterials.json
     ```

---

## 三、视觉验收与安全归档纪律

- **1080p 真实离线视图验收**：执行 `corepack pnpm build:deliverables && corepack pnpm verify:attribution`，用宿主可用的图像查看工具肉眼复核 `_external/attribution-shots/<slug>-1080p-hidden-dom.png`，确认模型完整落入 16:9 安全框（不贴底边/不与提示胶囊重叠）、高光自然、铭牌清晰、WebP/量化后无可见锯齿或贴图色偏；
- **修改前备份**：`optimize-glb.mjs` 写入前会自动将旧 GLB 备份至 `_external/versions/models/`；绝不破坏 `references/` 只读原始资料；
- **历史电影轨说明**：离线 Blender MP4 电影轨（`render_cinema_shot.py` 等）已于 ADR-057 归档至 `_external/archive-media-rail-20261207/`，如未来确需恢复宣传片渲染可从该目录按需恢复。

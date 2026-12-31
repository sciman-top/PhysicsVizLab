# 跨引擎 PBR 材质、母件库、装配与导出验证红线

> 材质与母件完整列表以机读真源 `src/design/physicalMaterials.json` 与 `assets/library/lab_kit.source.json` 为准，不在此手工抄录。

## 一、Khronos glTF 2.0 尺度与材质铁律
- **公制真实尺度**：`1 Blender Unit = 1 m`；所有部件在父节点应用缩放（`scale = (1, 1, 1)`），原点落在物理安装基准面或旋转轴心。
- **跨引擎单源（OpenPBR）**：Blender 通过 `tools/blender/pbr_materials.py`、Three.js 通过 `src/render/studioLookDev.ts`（`createThreePhysicalMaterial`）共读 `src/design/physicalMaterials.json`。严禁在脚本里另起手写数值造成双源漂移。
- **数据贴图色彩空间与法线方向**：
  - 凡非颜色通道（`ORM`、`Roughness`、`Metallic`、`AO`、`Normal`、`Bump`）贴图在 Blender Image Texture 节点必须设 `colorspace_settings.name = 'Non-Color'`；仅 `Base Color` / `Emissive` 用 `sRGB`；
  - glTF 2.0 / Three.js 遵循 OpenGL `+Y` 切线空间法线；从 DirectX (`-Y`) 来源引入法线贴图时必须翻转 G 通道；
  - glTF 标准 ORM 打包顺序：`R = Occlusion (AO)`、`G = Roughness`、`B = Metallic`，且 `optimize-glb.mjs` 强制对 ORM/法线走无损 WebP。

## 二、公制母件库（`assets/library/lab_kit.blend`）复用
- 变更母件库或材质真源后，依次运行：
  ```powershell
  corepack pnpm build:lab-library
  corepack pnpm validate:lab-library
  corepack pnpm lookdev:lab-library
  ```
- 链接复用优先 `link=True`；若仅需修改尺寸参数，优先调节 Geometry Nodes Modifier 输入而非破坏母件拓扑。

## 三、装配、硬表面与发光面 Lookdev 红线
1. **平滑着色、切线导出与对称件去重 AO**：
   - 圆柱/管状件平端盖必 `bmesh.ops.split_edges`，或加 `WEIGHTED_NORMAL` 修改器 + 微倒角，杜绝侧面出现暗带渐变；
   - 布尔运算后必须清理共面重合面（Z-fighting）与非流形边；
   - 需在 Three.js 启用拉丝/车削金属 `anisotropy` 的 GLB，导出时必须启用 `export_tangents=True` 并经 `validate:models` 确认 0 err/0 warn；左右完全对称部件（如光学端座）须先烘焙单份再共享 `obj.data` 网格实例化，提升 Cycles AO 图集纹素密度约 30% 并减小 GLB 体积。
2. **机械接触与物理一致性**：
   - 接触件（电刷-换向器、接线柱-底座、滑片-电阻丝）用共享坐标常量定位并留 `0.001–0.003` 微过盈抵消倒角缝隙，杜绝悬空穿帮；
   - 教学仪表盘/磁体端面遵循教学外观契约（如蹄形磁体端面与极性同色、表盘刻度与指针颜色强对比）。
3. **发光面与玻璃材质**：
   - 灯泡/灯丝的物理电功率（W）与渲染发光强度（Emission Strength）不同量纲，渲染侧按 `AgX` 下不过曝白块为基准标定；
   - 光学透镜或玻璃罩若需透视内部结构，控制 `roughness` 与菲涅耳掠射反光，避免遮挡内部物理机制。

## 四、导出后校验闭环
- 所有 GLB 必须通过 `corepack pnpm validate:models`（Khronos `gltf-validator` 0 error / 0 warning、`stableNodeNames` 存在、`asset.copyright` 匹配、与 `scene.json` `sizeBytes`/`sha256` 逐字节一致）；
- 格式校验通过不等于视觉与接触正确——重大改动须在真实浏览器中旋转前/后/斜/底四视角目视核查接缝、穿模与材质高光。

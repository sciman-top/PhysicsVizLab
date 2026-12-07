# tools/blender — Blender 4.5 LTS 参数化教具与公制实验室母件库管线

## 环境与便携版约定
- 推荐并锁定版本：**Blender 4.5 LTS**（API 稳定，支持期至 2027）；本机便携版路径为 `.tools/blender/4.5.9/`（已 `.gitignore`，可通过 `BLENDER_BIN` 环境变量覆盖）。
- 环境预检（生成参数化螺旋并执行基础 GLB 校验）：

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File tools\blender\precheck.ps1
```

## 现役脚本与工程命令
- **滑动变阻器 3D 资产**：`build_rheostat_v3.py` → 产出 `assets/models/rheostat/rheostat.{blend,glb,source.json}`（连续整杆 22 匝螺旋与正面擦亮接触轨）。
- **直流电动机 3D 资产**：`build_dc_motor.py` → 产出 `assets/models/dc-motor/dc-motor.{blend,glb,source.json}`（单匝等效线圈、铜半环换向器与磁极支架）。
- **公制实验室通用母件库（ADR-053）**：`pbr_materials.py` 直接读取 `src/design/physicalMaterials.json` 生成与 Three.js 同源的 15 种跨引擎 PBR 材质；`build_lab_asset_library.py` 构建 `assets/library/lab_kit.blend`（15 种材质 + 11 套棚拍/教具集合，含 3 套 Geometry Nodes 参数化 Rig）。
- **统一工程校验与优化命令**：
  - `corepack pnpm build:models`：经共享 `resolve-blender.mjs` 自动调用便携版 Blender 4.5 LTS 批量重建全部 3D 教具并串联 `optimize:models` + `validate:models`（单课可用 `node tools/blender/run-model.mjs --scene dc-motor --optimize`）
  - `corepack pnpm build:lab-library`：构建公制母件库 `assets/library/lab_kit.blend`
  - `corepack pnpm validate:lab-library`：校验母件库与 15 项跨引擎 PBR 材质真源
  - `corepack pnpm lookdev:lab-library`：渲染 1080p 棚拍预览图至 `_external/lookdev/lab-kit-preview.png`
  - `corepack pnpm optimize:models`：自动发现全部 `scene.json` 声明的 3D GLB，执行 `dedup + weld + KHR_mesh_quantization + EXT_texture_webp` 压缩
  - `corepack pnpm validate:models`：自动校验全部 3D GLB 的字节长度、SHA-256、稳定节点合同、`asset.copyright` 与 Khronos `gltf-validator`（0 error / 0 warning）
- 所有脚本零网络依赖；已退役的早期媒体轨脚本 `build_rheostat.{py,ps1}` 归档于 `_external/archive-legacy-blender-20261208/`，历史逐帧电影轨归档于 `_external/archive-media-rail-20261207/`（ADR-057）。

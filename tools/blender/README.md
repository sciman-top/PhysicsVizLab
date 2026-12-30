# tools/blender — Blender 4.5 LTS 参数化教具与公制实验室母件库管线

## 环境与便携版约定
- 推荐并锁定版本：**Blender 4.5 LTS**（API 稳定，支持期至 2027）；本机便携版路径为 `.tools/blender/4.5.9/`（已 `.gitignore`，可通过 `BLENDER_BIN` 环境变量覆盖，由 `resolve-blender.mjs` 自动解析）。

## 现役脚本与工程命令
- **5 套现役 3D 教具资产**（由 `run-model.mjs` 统一调度）：
  - `build_rheostat_v3.py` → `assets/models/rheostat/`
  - `build_dc_motor.py` → `assets/models/dc-motor/`
  - `build_magnetic_field.py` → `assets/models/magnetic-field/`
  - `build_solenoid_ampere.py` → `assets/models/solenoid-ampere/`
  - `build_convex_lens_bench.py` → `assets/models/convex-lens/`
- **公制实验室通用母件库（ADR-053）**：`pbr_materials.py` 读取 `src/design/physicalMaterials.json` 生成与 Three.js 同源的跨引擎 PBR 材质；`build_lab_asset_library.py` 构建 `assets/library/lab_kit.blend`。
- **统一工程校验与优化命令**：
  - `corepack pnpm build:models`：批量重建全部 3D 教具并串联 `optimize:models` + `validate:models`（单课可用 `node tools/blender/run-model.mjs --scene <slug> --optimize`）
  - `corepack pnpm build:lab-library`：构建公制母件库 `assets/library/lab_kit.blend`
  - `corepack pnpm validate:lab-library`：校验母件库与跨引擎 PBR 材质真源
  - `corepack pnpm lookdev:lab-library`：渲染 1080p 棚拍预览图至 `_external/lookdev/lab-kit-preview.png`
  - `corepack pnpm optimize:models`：压缩全部 `scene.json` 声明的 3D GLB
  - `corepack pnpm validate:models`：校验全部 3D GLB 的体积、SHA-256、节点合同与 `gltf-validator`
- 所有脚本零网络依赖；已退役的早期脚本归档于 `_external/`。

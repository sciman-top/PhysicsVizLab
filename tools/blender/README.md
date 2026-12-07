# tools/blender — Blender 参数化资产与电影级离线渲染管线

## precheck（环境预检）
闭环：版本报告 → glTF 导出插件 → 参数化螺旋（docs/02 方程）→ 导出 GLB → 最小 GLB 校验（magic/version/JSON chunk/asset+meshes）。

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File tools\blender\precheck.ps1
```

- 结果写入 `evidence/T02/blender-precheck.md`；退出码 0=通过，1=失败或未找到 Blender。
- 未安装时脚本会给出 BLOCKED 报告——这正是 T02 任务书"环境预检不过直接 BLOCKED"的执行入口。
- 推荐版本：Blender 4.5 LTS（API 稳定，支持期至 2027）。其他 4.x 可用但版本号须记入证据；V3 资产切片（T12 起）与电影轨（ADR-050）锁定仓内便携版 `.tools/blender/4.5.9/`。

## 约定与入口
- **媒体轨正式建模脚本**：`build_rheostat.py`（配合 `build_rheostat.ps1`），产物落 `assets/models/rheostat.{blend,glb,source.json}`，由 `corepack pnpm validate:model` 校验。
- **课堂轨 V3 高保真建模脚本（ADR-042 / T12）**：`build_rheostat_v3.py`（锁定 `.tools/blender/4.5.9/blender.exe -b --python tools/blender/build_rheostat_v3.py`），产物落 `assets/models/candidates/rheostat-v3/rheostat-v3.{blend,glb,source.json}`，由 `corepack pnpm validate:model:v3` 校验，体量审计走 `corepack pnpm optimize:model:v3`。
- **同源电影级轨迹桥（ADR-050）**：先运行 `corepack pnpm cinema:trajectory`（`export-physics-trajectory.mjs`）从 `src/domain/` 导出确定性 24fps 轨迹 JSON 至 `_external/cinema/`，再运行 `corepack pnpm cinema:render`（`run-cinema-shot.mjs` 驱动 `render_cinema_shot.py` 与 FFmpeg）输出 1080p MP4。
- **实验室通用资产库（ADR-053）**：`pbr_materials.py` 直接读取 `src/design/physicalMaterials.json` 为 Blender 4.x 创建与 Three.js 同源的 PBR 材质（含单面裁剪与 `KHR_materials_volume` 透射厚度）；运行 `corepack pnpm build:lab-library` 构建公制尺度可链接资产库 `assets/library/lab_kit.blend`（13 种材质 + 8 套棚拍/教具集合）、`corepack pnpm validate:lab-library` 执行全字段完整性校验、`corepack pnpm lookdev:lab-library` 渲染 1080p 棚拍图至 `_external/lookdev/lab-kit-preview.png`；新 3D 专项校验器复用共享底座 `tools/models/lib/glb-audit.mjs`。
- 本目录脚本不得依赖网络；导出 GLB 的 Validator 正式结果以 glTF Validator CLI 及专项几何审计回执记录。

# tools/blender — T02 资产管线工具

## precheck（环境预检，T02 第一步）
闭环：版本报告 → glTF 导出插件 → 参数化螺旋（docs/02 方程）→ 导出 GLB → 最小 GLB 校验（magic/version/JSON chunk/asset+meshes）。

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File tools\blender\precheck.ps1
```

- 结果写入 `evidence/T02/blender-precheck.md`；退出码 0=通过，1=失败或未找到 Blender。
- 未安装时脚本会给出 BLOCKED 报告——这正是 T02 任务书"环境预检不过直接 BLOCKED"的执行入口。
- 推荐版本：Blender 4.5 LTS（API 稳定，支持期至 2027）。其他 4.x 可用但版本号须记入证据；V3 资产切片（T12 起）按 ADR-042 锁定仓内便携版 `.tools/blender/4.5.9/`。

## 约定
- **媒体轨正式建模脚本**：`build_rheostat.py`（配合 `build_rheostat.ps1`），产物落 `assets/models/rheostat.{blend,glb,source.json}`，由 `corepack pnpm validate:model` 校验。
- **课堂轨 V3 高保真建模脚本（ADR-042 / T12）**：`build_rheostat_v3.py`（锁定 `.tools/blender/4.5.9/blender.exe -b --python tools/blender/build_rheostat_v3.py`），产物落 `assets/models/candidates/rheostat-v3/rheostat-v3.{blend,glb,source.json}`，由 `corepack pnpm validate:model:v3` 校验。
- 本目录脚本不得依赖网络；导出 GLB 的 Validator 正式结果以 glTF Validator CLI 及专项几何审计回执记录。

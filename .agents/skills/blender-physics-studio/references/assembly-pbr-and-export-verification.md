# 社区装配、贴图色彩空间与导出验证纪律

本参考文档吸收三个社区 Blender 技能仓库中与版本无关的工作流规则，作为 `blender-physics-studio` 技能的按需加载细则：**`EL4CTEO/blender-skills`**（MIT）、**`dcc-mcp/dcc-mcp-blender`**（MIT）与 **`oh-ashen-one/blender-agent-skills`**（MIT），均于 2026-12-14 核实仓库元数据与技能原文。其中 Blender 5.3 专属 API 条目一律不照搬——本仓锁定 Blender 4.5 LTS。

---

## 一、数据贴图色彩空间、法线约定与 ORM 打包

1. ORM/ARM、切线空间法线等**数据贴图必须设为 Non-Color**；ORM 通道约定 `R:AO / G:Roughness / B:Metallic`，与本仓 glTF 2.0 打包约定一致（见 [物理 PBR 材质标准](./pbr-and-asset-library.md)）。
2. Blender 切线法线约定为 **+Y**；来源为 DirectX（−Y）的切线法线必须翻转绿通道（社区脚本入口 `--dx-normal`），混用会得到凹凸反向的假高光。
3. 出处：`EL4CTEO/blender-skills` 的 `skills/blender-pbr-materials/SKILL.md`（MIT，最近推送 2026-12-11，自述 Blender 5.3 工作流；本节规则与版本无关）。

## 二、灯光与发光面（Lookdev）

1. **灯泡额定功率不等于发射辐射功率**（原文 “Do not equate an electrical bulb rating with emitted radiant power.”）：画面标注瓦数时，渲染发光强度按表现另行设定并在场景合同声明，不把额定值直接填进辐射强度。
2. 发光面的**大小与距离决定高光形状与阴影软度**：调整灯丝/发光体几何时同步核对高光与软阴影，不单独靠强度值“修正”。
3. 出处：`EL4CTEO/blender-skills` 的 `skills/blender-lighting-lookdev/SKILL.md`（MIT，2026-12-14 核实）。

## 三、装配陷阱与“按连接图校验”

1. 警句原文：“the code runs, the viewport looks plausible, and the model is wrong”——脚本跑通、视图大致像，不构成装配正确的证据。
2. 装配后**按连接图校验**：以声明的连接拓扑为验收真源（本仓如变阻器即 `src/domain/rheostat.ts` 的 `TOPOLOGY` 表，各课题另有 `scene.json` 合同），逐点核对接触、贴合与父子关系，不做肉眼扫视式验收。
3. 出处：`dcc-mcp/dcc-mcp-blender` 的 `skills/dcc-blender-assembly-pitfalls/SKILL.md`（MIT，最近推送 2026-12-14；清单在 **Blender 4.5.13 LTS 无头环境实测**，附 Blender 4.5+ 的连接校验脚本）。

## 四、导出验证纪律

1. **没看过的截图不算验证**（原文 “an unviewed screenshot is not verification; capture with HUD, open it, judge it, then commit”）：截图须带 HUD、真正打开并逐项判定后才算通过。
2. **分阶段构建 + 确定性全量重建**：复杂教具分阶段设检查点；`build_all.py` 式确定性重建保证同一输入得到同一产物。
3. **独立后台 Blender 进程重导入验证**：导出后另起无头 Blender 进程重新导入 GLB，核对网格数、三角数、材质数与字节数，不信任导出方自述。本仓当前由 `corepack pnpm validate:models`（Khronos glTF Validator + `scene.json` 的 `sizeBytes`/`sha256` 合同）承担导出校验；社区做法把重导入计数记入 `export-verification.json`，属需要更强证据时再补的回执，不是新增门禁。
4. 出处：`oh-ashen-one/blender-agent-skills`（MIT，最近推送 2026-09-15；`concept-target-visual-gate` 与 `blender-staged-scene-construction` 两个 SKILL.md）。

## 五、适用边界

- 本仓运行面为 **Blender 4.5 LTS、WebGL2、离线 `file://`**；任何社区条目落地前先过这条边界。
- 任何 GLB 字节变化都必须同步对应 `scene.json` 的 `sizeBytes` 与 `sha256`（既有合同，经 `corepack pnpm validate:models` 校验）；重导入计数类回执（如社区的 `export-verification.json`）与该合同配合使用，不替代它。

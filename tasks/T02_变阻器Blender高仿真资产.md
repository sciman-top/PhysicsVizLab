# T02 — 滑动变阻器真 3D 资产（最重要的 G1，历史归档）
**前置**：G0 几何/端口图通过（证据 `evidence/G0-rheostat-science-audit.md`，docs/05 G0 执行细则）；可与 T01 并行。
**环境预检（第一步，未通过直接 BLOCKED）**：运行 `powershell -NoProfile -ExecutionPolicy Bypass -File tools\blender\precheck.ps1`（版本报告→glTF 插件→参数化螺旋→导出 GLB→最小校验，报告自动写入 `evidence/T02/`）；不可用则不进入建模，产出 BLOCKED 报告与所需环境清单。推荐 Blender 4.5 LTS（tools/blender/README.md）。
## 任务
- 在细化资产和动画前，先用当前可检查资产生成关键帧，审查 16:9 构图、接触关系、前后遮挡和红色有效段；批准后才进入路径动画。
- 基于真实照片和经审核的工程基准，建模黑色支架、瓷筒、两端导体环、金属杆、滑片、四端口、连续螺旋绕线；记录未实测尺寸。
- 采用 Blender Python/几何节点协助产生高匝数电阻丝；每一段绕线拥有连续中心线，模型可前后旋转、局部放大。
- 使用保守 PBR 材质；优先准确形状及比例，再调高质感；将可动态高亮的电阻丝模型参数和接触位置导出。
- 输出 `.blend`、`.glb`、导出脚本、几何参数文档、多机位真实模型截图及 glTF Validator 结果。
- **降级预案**：Blender 管线失败时，可交付 Three.js 程序化螺旋作为临时对照物（显式标记 `TEMP-NOT-G1`，不冒充资产验收），G1 关卡要求不降低；同时记录阻塞原因与恢复计划。
## 写入范围
`assets/models/`、`tools/blender/`、`evidence/T02/`、本任务书状态块；GLB 集成代码改动需集成代理批准（docs/06 共享层归属）。
## G1 验收
关键帧先通过构图、接触和遮挡审查；真正可编辑、可旋转的网格存在；从背面看到连续绕线；滑片接触合理；接点 A/B/C/D 与照片对应；没有“正面一排竖线假装 3D”。AI 静态效果图不能交付替代。

## 状态
- STATUS: VERIFIED（参数化教学装置范围）
- 证据: `assets/models/rheostat.blend`、`rheostat.glb`、`rheostat.source.json`；`evidence/T02/gltf-validation.json` 为 0 error/0 warning/0 info；`evidence/T03` 多浏览器多机位截图。
- 阻塞: 无结构阻塞。
- 风险: 接触舌、绝缘工艺与实物尺寸仍非计量级复刻；独立人工视觉/科学 QA 与真实测量待补。

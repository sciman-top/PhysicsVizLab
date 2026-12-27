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

---

## 六、硬表面工业教具平直倒角与无缝单网格纪律（《磁场与磁感线》沉淀）

1. **避免 8 点 45° 倒角 + `smooth_angle=45°` 导致方柱“偏圆”与直/弯接驳折痕**：
   - 反例：蹄形磁体直臂若采用 8 边形 45° 倒角且以 `45°` 拆边，平直大面会被平滑法线插值成枕状圆柱，且直臂与圆弧弯头交界会出现明显明暗接驳折痕；条形磁体若在中间额外插接金属分缝环也会显得生硬。
   - 标准解法：矩形工业教具截面使用**平直主平面 + 小半径 3 段微圆角（`make_rounded_rect_profile`）**，将直臂与高密度圆弧（≥ 36 段）构建为**单一连续网格 + 双材质槽**（例如红 N / 蓝 S 零缝隙分色），并以 **`22°–26°` 低角度拆边**锁死主平面法线，既保方正工业体量感又彻底消除弯段接驳折痕。
2. **教具铭牌主视面一体化贴附**：
   - 除主视面立体浮雕极性字母（正面 `N/S`，避免顶面/背面多余字样干扰）外，在主视面安全区嵌贴 `[0, 1]` 满铺 UV 的拉丝铝蚀刻铭牌并登记 `nameplateSources` 与 `attributionMaterials`，随 3D 教具同步受光旋转且通过 `validate:models` 校验。
3. **Weighted Normals（面积加权法线）+ Cycles 独立 `AO_UV`（`TEXCOORD_1`）分体烘焙**：
   - 对带微圆角倒角的工业硬表面教具，优先使用 `WEIGHTED_NORMAL` 修改器（`mode='FACE_AREA'`, `weight=50`, `keep_sharp=True`）配合 `edge.smooth = False` 标记锐边（仅对独立圆柱/管段端盖保留 `split_edges` 防法线污染），兼顾大平面光学平整与倒角高光丝滑。
   - 多组件同文件建库（如条形/蹄形磁体）烘焙缝隙环境光遮蔽时，先临时拉开各组件间距避免互相遮挡，在独立第二套 UV（`AO_UV` / `TEXCOORD_1`）上 `smart_project + pack_islands` 烘焙 1K Non-Color AO 贴图，连入 `glTF Material Output` 的 `Occlusion` 槽导出（经 `optimize-glb.mjs` 自动无损转 WebP），既不干扰 `TEXCOORD_0` 的平铺微噪点 UV，又为凸字根部、铭牌框与铆钉缝隙提供真实立体暗部。
4. **杜绝“过时 Docstring 诱发反复回归” + GLB 材质绑定契约锁**：
   - 反例：《磁场与磁感线》代码已将 `Horseshoe_PoleFace_N/S` 改为红/蓝涂漆，但脚本头部 docstring 仍残留旧描述 `bare-steel pole faces`，导致不同会话连续 3 次误把两极端面改回灰色裸钢。
   - 铁律：修改模型外观意图时必须同步清理文件头 docstring 与前端材质注释中的旧描述；对易反复回归的关键材质/节点绑定，在 `src/contracts/scene-manifest.test.ts` 中直接解析 `.glb` 二进制 JSON chunk 断言 `node -> mesh -> primitive.material -> material.name`，用毫秒级自动化测试锁死不变量。
5. **高位指示仪器低沿敞口表盘、无极性中性刻度与柱面铭牌互斥留白（《通电螺线管与安培定则》沉淀）**：
   - **高位仪器零遮挡**：高于默认相机视线高度的 3D 指示仪器（如螺线管正上方小磁针），其金属表壳外沿必须低于指针旋转平面、采用**低沿敞口表盘**（表盘下沉、指针清晰抬高于表壳上沿），避免在默认 3/4 正面仰视视角下被表壳侧壁遮住红蓝磁针。
   - **无背景场仪表表盘严禁印制同色固定极性标**：在理想化忽略地磁场/外部参考场的可翻转指示仪表（如实验室小磁针、双极性电表表盘）上，静止表盘底面严禁印制与旋转指针同色的固定红/蓝极性三角；否则极性切换或外场反平行时会出现“红针压蓝标、蓝针压红标”的视觉科学冲突。静止表盘统一保持无极性中性刻度。
   - **柱面装饰环与铭牌互斥留白**：为线圈骨架/筒体新增端面法兰或金属限位箍环时，必须显式校验其轴向坐标区间不与 `*_Attribution_Plaque` 铭牌重叠，并在覆盖绕线/铁芯/小磁针等全教学阶段的 1080p 离线截图上逐张肉眼复核。

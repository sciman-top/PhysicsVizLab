# 任务验收证据 — 第三轮全面深审 + 受控实战验收

按 `evidence-template/RELEASE_EVIDENCE_TEMPLATE.md` 填写；不适用字段填 `N/A + 原因`。

- **任务 ID**：AUDIT-20261108（第三轮全面深审）＋ 受控验收 V1/V2/V3
- **目标/范围**：全仓深度审查；修复物理/教学/资产/门禁缺陷；大砍外围负担；证明"可复现"与"门禁会失败"；不改变技术栈与终态架构
- **工作分支/Commit**：`main`，起点 `90f4a02`，本次切片 `1b71318`（物理）→ `976cab0`（资产）→ `d7eee3d`（门禁）→ `0b18590`（收敛）→ `e009241` + `afb2da1`（完整性字节修复）。**未推送**。
- **输入材料及版本**：`docs/00~11`、`docs/09` ADR-001~033、`examples/rheostat_golden_cases.json`（58 条）、`assets/models/rheostat.{blend,glb,source.json}`、`storyboard/*`、`references/`（53 文件，只读）

## 实际修改文件

四组提交共 96 个文件，按主题：
1. **物理与教学**：`src/domain/{rheostat,rheostat-circuit,dc-motor}.ts`＋测试、`src/render/{JouleCanvas,MotorCanvas}.tsx`、`src/scenes/{RheostatLesson,WireDiagram}.tsx`＋测试
2. **资产**：`tools/blender/build_rheostat.py`、`assets/models/rheostat.{blend,glb,source.json}`、`tools/models/validate-rheostat.mjs`、`src/render/HelixCanvas.tsx`、`evidence/T02/gltf-validation.json`
3. **门禁**：`storyboard/{shots,shots.schema,storyboard.schema,*.keyframes}.json`、`storyboard/renders/*`、`tools/storyboard/{runtime,render-keyframes}.mjs`、`src/runtime/{stageMetrics,useStageMetrics,useTeachingClock}.ts`、`src/scenes/{Joule,Motor}Lesson.tsx`、`tools/fonts/build-subset.py`、`src/ui/fonts/*`、`tests/e2e/baseline.spec.ts`
4. **收敛**：`.gitignore`、`.gitattributes`、`AGENTS.md`、`CHANGELOG.md`、`README_先读我.md`、`docs/02_工程架构.md`、`deliverables/README.md`、`references/*`（3 段旧视频移出＋5 个文件字节重登记）、`prompts/`（删除，已归档）、`src/styles.css`、`src/ui/tokens.ts`、`evidence/AUDIT-20261108/*`

## 实际运行命令（附退出码）

| 命令 | 主仓 | 干净副本（V1） |
|---|---|---|
| `pnpm install --frozen-lockfile` | — | 0 |
| `pnpm lint` | 0 | 0 |
| `pnpm typecheck` | 0 | 0 |
| `pnpm test` | 0（**190/190**，16 文件） | 0（**193/193**） |
| `pnpm test:e2e` | 0（9/9） | 0（**9/9**，44.5 s） |
| `pnpm build` | 0 | 0 |
| `pnpm validate:model` | 0（Khronos 0/0/0） | 0 |
| `pnpm fonts:check` | 0（6 文件 / 774 码位） | 0 |
| `pnpm verify:integrity` | 0（53 文件） | 0（**首次运行 1，见缺陷 D1**） |
| `pnpm storyboard:render` | 0（19 帧，13 断言全过） | 0（19 帧，**19/19 逐字节一致**） |
| `pnpm storyboard:animatic` | 0（5/12/12 s @ 12 fps） | 0（**3/3 逐字节一致**） |
| `pnpm storyboard:check` | 1（19 帧待人工批准，设计如此） | — |
| `pnpm export:media` | 1（关键帧门禁阻断，未开始编码，设计如此） | — |

日志：主仓 `evidence/AUDIT-20261108/gate-*-{before,after}.log`；副本 `replay-*.log`；故障注入 `ft*.log`。

## 真 3D 资产（G1）

- `assets/models/rheostat.glb`：500324 B，`sha256=9b8dd8092ab243cb8d26e060cece4018b2f8f2346cf0414ef08df1f8940c825c`
- glTF Validator：**0 errors / 0 warnings / 0 infos**；19 网格 / 19 primitive / 16850 顶点 / 5 材质 / 0 纹理
- 稳定节点合同：`ResistanceWire_Continuous`、`Slider_Assembly`、`Ceramic_Core`、`Upper_Rod`、**`Upper_Rod_Right`**、`Terminal_A~D`

## 实际 GPU / 浏览器（G2/G6）

- GPU：NVIDIA GeForce GTX 1650 SUPER，驱动 32.0.16.1656（**真实 GPU，非 SwiftShader**）
- Chromium：Playwright `chromium-1254`
- Node v24.12.0 / pnpm 12.18.0 / FFmpeg `D:\TOOL\ffmpeg\bin\ffmpeg.exe`（见 docs/07：该构建为 GPL，仅外部调用）

## 浏览器截图 / 视频 / 渲染回执

- 关键帧：`storyboard/renders/{rheostat,joule,dc-motor}/*.png`（19 张，1920×1080，均来自 `stage-frame`）
- Contact Sheet：`storyboard/contact-sheets/*.svg`（3）
- Animatic：`storyboard/animatics/*.mp4`（3，640×360 / 12 fps）
- 胶片带：`storyboard/filmstrips/*.png`（3，审查辅助，非证据）
- 渲染回执（渲染器版本、环境字段、哈希）：`evidence/storyboard/keyframe-render.json`、`animatic-render.json`、`filmstrip-render.json`

## 媒体输出

全部被两级门禁阻断（0 批准），**未生成定版媒体**。这是设计结果，不是失败：
`export:media` 在编码前 exit 1。

## 门禁状态

- G0 科学意图/分镜：**PARTIAL**（设计意图已写清，人工审查未完成）
- G1 资产：**VERIFIED**（Validator 0/0/0；节点合同含 `rodNodes` 双杆校验；故障注入 FT-1 证明删节点即失败）
- G2 实际渲染：**VERIFIED**（GTX 1650 SUPER 真渲染；`data-render-evidence=drawn`；19 帧 1920×1080）
- G3 运动/镜头：**PARTIAL**（`useTeachingClock` 已修丢时；Animatic 待人工审查；另见 docs/05 新增的"字幕带污染唯一率"口径警告）
- G4 物理：**VERIFIED**（58 条黄金用例 + 拓扑一致性 19 条 + 电动机行为 4 条 + 焦耳公式断言）
- G5 动画构图与节奏：**PARTIAL**（待人工批准）
- G6 预览性能诊断：**N/A**（可选，本轮未测；不要求特定 GPU）
- G7 媒体可复现：**VERIFIED**（V1：干净副本 19/19 帧、3/3 Animatic 逐字节一致）
- G8 画面因果：**VERIFIED**（焦耳公式与读数同源并有断言；四格结论逐格可核对）

## 遗留问题 / 阻塞 / 风险

1. **人工批准未完成**（阻塞）：19 帧 + 3 Animatic 需真实作者批准，自动化不能代签。
2. **8 帧仅供审查、1 帧不在片**：`rheo-05/06/07`、`joule-03/04`、`motor-03/04/05` 未锚定；`rheo-08-end` 的 `sliderP=1` 与 `setup.sliderP=0.72` 不同。要进片须先扩展 shot 合同。
3. **并行工作未提交**：另一会话的 ADR-034 工作（docs/05、docs/07、docs/09、`tools/storyboard/lib/{motion,colour,image-diff}.mjs`、`tools/media/export-all.mjs` 等）仍在工作区，**我未提交、未改动**。
4. **`references/` 体积**（55 MB/53 文件）主导克隆大小；若长期维护建议 Git LFS（需另立范围）。
5. **`C` 空文件**（0 字节，08:15 生成）：疑似别处重定向产生的垃圾，未删除。

## 本次验收发现并修复的缺陷

- **D1（真实）**：`* text=auto eol=lf` 会在干净克隆时改写 `references/` 的文本字节，使
  `verify:integrity` 失败——与"用户原始资料只读"直接矛盾，但在原工作区从不暴露。
  修复：`.gitattributes` 加 `references/** -text -eol -diff` + `git add --renormalize -- references`。
  验收：全新克隆 `verify:integrity` = 0。
- **D2（真实）**：`openRenderScene` 在 GLB 缺稳定节点时报 `page.waitForFunction: Timeout`，
  读者会去查浏览器而不是查模型。修复为等待任一终态并抛出根因文本。验收：FT-1c 直接报出节点名。

## 下一任务与前置条件

1. 作者审查 Contact Sheet 与 Animatic → `storyboard:approve` / `storyboard:animatic:approve`。
2. 决定风险帧与 `rheo-08-end` 的去向（改 `setup` 或降为审查参考）。
3. 全部批准后 `pnpm export:media`，再按本模板补媒体 SHA256 与颜色标签（docs/05、docs/07 已记录口径问题）。
4. 另会话的 ADR-034 工作如需收口，需单独提交并重跑 V1 复制品重放。

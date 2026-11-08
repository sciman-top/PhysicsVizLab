# 第三轮全面深审报告（2026-11-08）

- 审查对象：PhysicsVizLab `0.4.1` → `0.5.0`，起点 `90f4a02`
- 方式：全仓只读审查 → 真实成片像素核对（PNG / Animatic 胶片带）→ 逐层对照 `docs/00~11`、`docs/09` ADR、官方与社区实践 → 落地改造 → 全门禁复验
- 授权：用户授权“按你的推荐/建议连续自动修复和优化，直至完成所有任务”

---

## 0. 结论先行

**技术栈与终态架构不需要更换，也不应彻底重写；但“核心”之前有一批被门禁漏掉的真实缺陷，以及一批不必留在仓库里的外围面。**

本轮没有推翻 ADR-024 的收敛式判断（这是第三次复核），新增判断是：

1. **模型里存在“同义重复”**：接线拓扑在 `rheostat.ts` 与 `rheostat-circuit.ts` 各写一遍，数值一致所以任何测试都不会失败——一致是巧合而非保证。
2. **资产里有结构性错误**：金属杆是整根贯穿的，画面上从滑片本体内部穿过。glTF Validator 通过、单元测试通过，因为没有任何门禁在问“这个零件在物理上是否存在”。
3. **教学主张没有被测试**：电动机“反转电源即反转转向”在模型里其实不成立；“无换向器会停转”“A+C 最长路径在 B 端”同样只写在文案里。方向测试和确定性测试全绿。
4. **“设计批准”与“设计进了成片”是两件事**：19 张关键帧可以全部批准，而其中 12 张在成片里根本没有对应画面。合同里只写了“未锚定即风险参考”，没有任何机制核对它。

**是否应当彻底重构：不应。** 重写会丢弃的正是这轮修复依赖的护栏（58 条黄金用例、GLB 稳定节点合同、`stage-frame` 唯一输出边界、两级 SHA256 批准、`closed-interval-end-hold` 采样合同、教学时钟纯函数契约），却不会让任何一帧更好看、更正确或更可复现。

---

## 1. 修掉的缺陷

### 1.1 物理与教学（P0）

| 位置 | 缺陷 | 证据 | 处置 |
|---|---|---|---|
| `JouleCanvas.tsx` | 段内帧打印的公式用该段**整段时长**，而头条是**已流逝**能量：t=2 s 时 `Q = 2.0 J` 旁边印着 `1²×2×4.0 = 8.0 J` | 读代码即在；胶片带第 3 格可见 | 项改为 elapsed，公式之和与头条同源；新增 `formula_sum_round` 机器断言 |
| `JouleCanvas.tsx` | Q–t 曲线在 t=0 就画出整条未来曲线 | 胶片带第 1 格：Q=0 但曲线已到终点 | 曲线截到当前采样点 |
| `dc-motor.ts` | 库仑摩擦停转判定用 `Math.abs(driveTorque)`，反转后每次过零速都判停 | `reversePower` 全程只在 −0.03 rad 附近抖动 | 改为按当前转向的有符号驱动转矩比较 |
| `RheostatLesson.tsx` | 迁移挑战正确答案与自己的反馈文案矛盾（A+C 判“移到 B 端”，提示“P 到 A 越长”） | 读代码即在 | 由 `activeSegment` 推导答案与文案 |
| `WireDiagram.tsx` | 完整回路图里有“随阻值变暗的灯泡”，而 `calculateRheostat` 是纯端子对模型，从不计算分压 | 读代码即在 | 删除灯泡与其渐变；回路保持二端子 |
| `WireDiagram.tsx` | 端子标注另写一份坐标，C/D 柱压在滑杆上方 | 代码坐标 (162,22) vs 滑杆 y=19..26 | 标注改用位置表；C/D 柱移到支架外沿 |
| `tools/blender/build_rheostat.py` | `Upper_Rod` 为整根 6.48 长杆，与滑片 collar 同心 → 杆穿过滑片本体 | `rheo-04` 画面可见杆穿出滑块 | 拆为两根短杆 + 让位间隙；Validator 与运行时按 `rodNodes` 校验 |

### 1.2 视觉与读数（P1）

- `Math.round(pathProgress * 100)` 与 `1e6` 量化组合下，接近 1 的进度可能显示 100 % 而实际未到触点；改为端点在 0.5 % 内吸附 0/100 的 `percentLabel()`。
- 电动机 `data-time-seconds` 只保留 2 位小数（0.005 s 量化误差），与锚点核对精度不匹配；改为 6 位。

### 1.3 分层与资源（P1）

- `render/Watermark.tsx` ← `ui/watermarkStore.ts`，而 `ui/StageFrame.tsx` → `render/Watermark`：`render → ui → render` 环。水印是画面内容，移到 `render/`；存储移到 `runtime/`。
- `HelixCanvas` 在 GLB 下载全程每个 rAF 渲染只有雾和地板的空帧；改为资产就绪后启动帧循环。
- `preserveDrawingBuffer: true` 常开；改为仅 render-only（采样）模式开启。
- `useTeachingClock` 每次起步重置墙钟并夹掉负增量，标签页节流或长任务会**丢失**教学时间；改为按 rAF 时间戳增量推进。

---

## 2. 门禁补强（这轮最重要的产出）

### 2.1 锚点门禁：`shots.json.anchors`

```json
"anchors": [
  { "frameId": "rheo-02-contact-quarter", "at": 0.6 }
]
```

- 每条锚点必须指出帧在成片时间轴上的进度；解析时会用该帧自己的 `setupOverride` 推出进度，并在**一帧**容差内核对。写错位置会直接失败（本轮第一次运行就抓到了我自己把 `pathProgress` 当秒数除的错误）。
- `storyboard:render` 打印三类帧：**在成片轨道上 / 仅供审查 / setup 与 shots.json 不同因此未进入成片**。
- 当前事实（不再靠 README 声称）：

| 场景 | 在成片轨道上 | 仅供审查 | 未进入成片 |
|---|---|---|---|
| rheostat | 5 | rheo-05/06/07 | rheo-08-end（`sliderP=1` 与 `setup.sliderP=0.72` 不同） |
| joule | 3 | joule-03/04 | — |
| dc-motor | 3 | motor-03/04/05 | — |

### 2.2 状态发布：`publishStageMetrics`

断言原先读 `data-*` 属性，等价于“React 此刻提交到 DOM 的东西”。实测：被水合的标题节点在两次提交之间被读到，属性和节点都在，却读不到——完全正确的帧被判“状态未发布”。改为场景按 scene 键发布纯对象快照（`runtime/stageMetrics.ts` + `useStageMetrics`），属性只作回退与 WebGL 状态来源；同键分歧报错而非任选。

### 2.3 其他

- 字体子集语料加入 `storyboard/*.md`（661 → 766 码位）：审查用语与画面对齐时不再漏字。
- `validate:model` 与运行时都要求 `rodNodes` 中每一根都在 GLB 里。
- 新增测试：拓扑一致性 19 条、电动机行为 4 条、回路图 2 条（灯已移除、端子标注来自单一位置表）。

---

## 3. 砍掉的部分

| 项 | 处置 | 理由 |
|---|---|---|
| 13 个单文件 HTML 课件与远程构建截图（`deliverables/*.html|.png`，1.4 MB） | 移出仓库 | 用 CDN 版 three r128 写成，绕过 `stage-frame` 与当前资产合同；留在“读者找成品”的位置最误导 |
| 5 份静态子代理提示词（`prompts/`，5.6 KB） | 移出仓库 | 已由 `AGENTS.md` + `tasks/` 承载，内容过时 |
| 3 段旧视频（`07_原始附件/媒体{1,2,3}.mp4`，8.2 MB） | 移出仓库 | 与 `SHA256_manifest.csv` 对不上账；Git 历史仍可恢复 |
| 9 条死 CSS 选择器、4 个未使用颜色令牌 | 删除 | 画布与 SVG 已不再引用 |
| 离线预览包与启动器 | **维持移出**（历史决定） | ADR-020/021，本轮复核无新证据 |

全部移出项归档在 `_external/`（已 gitignore），**没有删除任何用户文件**——AGENTS D 要求“删除已跟踪的用户文件前先归档并给出恢复入口”。

**净效果**：仓库根目录少 1 个顶层目录（`prompts/`）与 21 个散落文件；`deliverables/` 只剩可由命令重建的产物与历史发行包。

---

## 4. 技术栈与架构是否最优

| 层 | 判断 | 依据（2026-11 事实） |
|---|---|---|
| Vite 8 + React 19.3（仅工作台） | 是 | 三个场景 `lazy()`，Stage 输出与 React 树无关 |
| Three.js r187 原生（不用 R3F/Drei） | 是 | 场景是“参数 → 场景图”，没有声明式复用的收益；且只有一个 WebGL 宿主 |
| Canvas 2D 手绘 | 是 | 焦耳热是粒子场、电动机是解析 2.5D，换 Pixi 换不到能力 |
| 手写闭式物理 | 是 | 要的是教材级闭式模型，不是刚体动力学 |
| Blender → GLB → Validator | 是 | 本轮唯一的资产缺陷证明“Validator 通过 ≠ 几何正确”，因此补了节点合同而非换工具 |
| Playwright 元素截图 + 状态驱动 | 是 | 确定性来自“这一帧何时算画完”；本轮把“画完”从 DOM 属性改成场景快照 |
| FFmpeg CLI | 是 | 比 wasm 快一个数量级；`ffmpeg-static` 版本落后且 GPL |
| 单包（非 monorepo） | 是 | `src/` 约 5k 行、单部署单元 |

**明确不采用**（本轮复核后仍不变）：R3F/Drei、Pixi、物理引擎、WebGPU 宿主、`zod`（与现有 JSON Schema 双真源）、`ffmpeg-static`、`troika-three-text`、Remotion（许可 + 镜头不是 React 树）、Motion Canvas（停更）。

**是否应当彻底重构：不应。** 判据与 ADR-024 相同：重写要能改善构图、运动、物理或媒体质量中至少一项。本轮 7 个 P0 缺陷全部在现有结构内被修复，其中 3 个正是**靠现有护栏**（Stage 合同、胶片带、黄金用例）才被发现。多包化同样不成立：二次复用需求未出现。

---

## 5. 门禁与验证

| 命令 | 结果 |
|---|---|
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | exit 0 |
| `pnpm test` | exit 0，**190/190**，16 文件 |
| `pnpm build` | exit 0 |
| `pnpm test:e2e` | exit 0，**9/9**，1.5 分钟 |
| `pnpm validate:model` | exit 0，Khronos 0/0/0，19 网格 / 5 材质 / 0 纹理 |
| `pnpm fonts:check` | exit 0，6 文件 / 766 码位 |
| `pnpm verify:integrity` | exit 0，53 个 `references/` 文件 |
| `pnpm storyboard:render` | exit 0，19 帧 1920×1080，**13 条机器断言全部通过** |
| `pnpm storyboard:animatic` | exit 0，5/12/12 s @ 12 fps |
| `pnpm storyboard:check` | exit 1，19 帧待人工批准（设计如此） |
| `pnpm export:media` | exit 1，关键帧门禁阻断，未开始编码（设计如此） |

**状态：工程门禁 VERIFIED；设计审批 PARTIAL（19 帧 + 3 Animatic 待人工批准）。**

---

## 6. 仍需人做的事（自动化不能代替）

1. **人工批准**：`storyboard:approve` / `storyboard:animatic:approve` 必须由真实作者执行，自动化只能校验哈希与门禁。
2. **决定风险帧是否进成片**：`rheo-05/06/07`、`joule-03/04`、`motor-03/04/05` 目前只在工作台可见。若要进片，先扩展 shot 合同（`setup` 或独立 shot），再批准——否则批准它们等于给成片背书上没画过的东西。
3. **`rheo-08-end` 的 `sliderP=1`**：成片轨道只有 `sliderP=0.72`，末帧画面与它不同。要么把 `setup.sliderP` 改成 1，要么把该帧降为审查参考。
4. **工程边界**：`references/` 含 55 MB 二值资料，Git 克隆体积主要来自它；若要长期维护，建议改用 Git LFS 或外部资料库（需另立范围）。

---

## 7. 边界与未做

- 未改动 `references/` 中任何**文件内容**；仅把 3 段对不上账的视频移出（内容在 `_external/` 与本机 Git 对象中）。
- 变阻器三维镜头仍没有 A/B/C/D 端子标注与电流路径折线——这是独立的镜头设计任务（3D 内文字需 `CanvasTexture` sprite）。
- `MotorCanvas` / `HelixCanvas` 仍是 700/600 行单文件。它们职责单一、没有驱动缺陷；等出现“Golden-frame 断言”需求再拆。
- WebGL 采样证据仍是 36 点网格距离判据（ADR-016），没有升级为全帧分析：分辨率不是它的缺陷，判据选择才是，而判据已有回归测试。

---

## 8. 回滚

按主题分别回滚，互不依赖：

| 主题 | 主要文件 |
|---|---|
| 物理与教学 | [`src/domain/joule.ts`](../../src/domain/joule.ts)、[`dc-motor.ts`](../../src/domain/dc-motor.ts)、[`rheostat.ts`](../../src/domain/rheostat.ts)、[`rheostat-circuit.ts`](../../src/domain/rheostat-circuit.ts)、[`src/render/JouleCanvas.tsx`](../../src/render/JouleCanvas.tsx)、[`MotorCanvas.tsx`](../../src/render/MotorCanvas.tsx)、[`src/scenes/RheostatLesson.tsx`](../../src/scenes/RheostatLesson.tsx)、[`WireDiagram.tsx`](../../src/scenes/WireDiagram.tsx) |
| 资产 | [`tools/blender/build_rheostat.py`](../../tools/blender/build_rheostat.py)、`assets/models/*`、[`tools/models/validate-rheostat.mjs`](../../tools/models/validate-rheostat.mjs)、[`src/render/HelixCanvas.tsx`](../../src/render/HelixCanvas.tsx) |
| 门禁 | `storyboard/{shots,shots.schema,storyboard.schema,*.keyframes}.json`、[`tools/storyboard/runtime.mjs`](../../tools/storyboard/runtime.mjs)、[`render-keyframes.mjs`](../../tools/storyboard/render-keyframes.mjs)、[`src/runtime/stageMetrics.ts`](../../src/runtime/stageMetrics.ts)、[`useStageMetrics.ts`](../../src/runtime/useStageMetrics.ts)、`src/scenes/*Lesson.tsx` |
| 收敛 | [`src/render/Watermark.tsx`](../../src/render/Watermark.tsx)、[`src/runtime/watermarkStore.ts`](../../src/runtime/watermarkStore.ts)、[`src/ui/StageFrame.tsx`](../../src/ui/StageFrame.tsx)、[`src/styles.css`](../../src/styles.css)、[`src/ui/tokens.ts`](../../src/ui/tokens.ts)、`deliverables/`、`prompts/`、`.gitignore` |

`_external/` 与 Git 历史是删除项的恢复入口；`references/` 用户原始资料未被删除。

# 深度审查与技术栈裁决（2026-11-07 · 第二轮）

- 审查对象：PhysicsVizLab `0.4.0`，起点 `f0bd762`，本轮改动见文末回滚段
- 审查方式：全仓只读审查 → **真实成片逐帧目视** → 对照官方文档与社区项目 → 实测门禁 → 落地改造
- 授权：用户授权"按推荐连续自动修复和优化，直至完成所有任务"

---

## 0. 结论先行

**技术栈不换，终态架构不彻底重构；但必须换掉三处"名不副实"，并砍掉四类外围负担。**

上一轮报告（`report-tech-review.md`）的技术栈结论本轮**实测复核为成立**。本轮新增的判断不是"选型错了"，而是：

1. **核心画面里仍有 P0 级科学/教学缺陷**，且都不是渲染 bug，而是"画面没有承担它声称要解释的因果"；
2. **四处"唯一真源"名不副实**——缓冲区里的既有缺陷（双份缓动、宿主字体、媒体入库、完整性清单）与本轮新发现的（公式与读数打架、相对归一化）叠加；
3. **"直接 import 字体包"这个看似正确的做法是错的**——这是本轮最重要的翻案。

若彻底重写，会丢失：58 条黄金用例、GLB 稳定节点合同、Stage 唯一输出边界与两级 SHA256 批准、`closed-interval-end-hold` 采样合同、教学时钟纯函数契约。**重写不改善任何一项画面质量。**

**是否应当彻底重构：不应。** 理由与代价见 §4。

---

## 1. 真实像素核对（本轮最重要证据）

逐帧查看 `storyboard/renders/` 的 1920×1080 关键帧，以及从 MP4 抽出的实际帧。以下问题**从像素上直接可见**。

### 1.1 焦耳热：公式与读数会互相矛盾（P0，科学诚信）

旧实现中 `Q` 是**积分量**，而打印的公式用**瞬时** `I`、`R` 乘**总时长**：

```
Q = 60.0 J
Q = I²Rt = (2 A)² × 2 Ω × 12.0 s     ← 这个式子算出来是 96 J
```

`I` 一旦分段变化，两者必然背离。观众看到的是一屏自相矛盾的算术，而这是全片唯一的定量证据。

**修复**：`src/domain/joule.ts` 让每个阶段携带自己的 `I²RΔt`，画面把各项**相加**打印。印刷的每一项都是模型真正用过的数，矛盾在结构上不可能发生。

### 1.2 焦耳热：`Q = I²Rt` 只是屏幕上的文字（P0，教学）

旧成片 12 秒内 `I` 与 `R` 全程常量。观众看到一条直线，被要求相信两个指数。

**修复**：三段参数程序，**每段只改一个因素**：

| 时段 | I | R | P = I²R | 相对斜率 |
|---|---|---|---|---|
| 0–4 s | 1 A | 2 Ω | 2 W | 1×（基准） |
| 4–8 s | 2 A | 2 Ω | 8 W | **4×** ⇒ `Q ∝ I²` |
| 8–12 s | 2 A | 4 Ω | 16 W | **2×** ⇒ `Q ∝ R` |

新增 Q–t 曲线作为镜头主体：折点本身就是证据。若同时改两个因素，斜率不可归因，因此禁止。

### 1.3 焦耳热：108 J 画得比 104 J 更冷（P1，视觉编码）

修复 1.2 后立刻暴露：离子颜色与振幅按 `heatFactor = Q / Q_本节目` 归一化。于是参数对照帧（Q = 108 J，节目总量 216 J ⇒ 0.50）比成片末帧（Q = 104 J，节目总量 104 J ⇒ 1.00）**画得更冷**。

**同一视觉语义不能依赖当前在跑哪段程序。**

**修复**：拆分两个量——`heatFactor` 只用于 Q–t 的纵轴刻度；新增 `heatLevel = Q / 112 J`（固定视觉参考），颜色与振幅只读它。测试断言"更大 Q 不得画出更冷的画面"。

### 1.4 焦耳热：状态跨帧泄漏（P0，证据诚信）

`joule-05-end`（`t = 12`）渲染成 `R = 4 Ω`、`Q = 48 J`——因为上一帧把 I/R **钉住**了。参数对照帧会污染其后所有帧。

**修复**：`applySceneParams` 在焦耳热场景先点"恢复成片参数程序"解除钉住；关键帧合同新增 `boundary` 类型覆盖段落边界。

### 1.5 电动机：铁芯与转轴缺失，随后又被画在绕组前面（P0，结构）

旧成片只有线圈在磁极间转动，看不到铁芯、看不到转轴——"绕固定轴转动"没有承载物。

补画后引入新缺陷：深度偏置写成 `-260`。绘制顺序是**降序**（大 depth 先画，即更靠后），负偏置把铁芯推到最后，于是它遮住了红色引线。改为 `+60` 后，绕组正确地包在铁芯外面。

### 1.6 变阻器：程序化假几何（P0，证据诚信）

`HelixCanvas` 在 GLB 加载后**凭空追加**：

- `Slider_ContactArm` / `Slider_ContactShoe`，y 硬编码 `-0.24` / `-0.46`，既不与 `helixPoint()` 的半径对齐，也不随 `sliderP` 更新——接触片根本不跟着线圈走；
- `Procedural_Apparatus_Details`：两组"紧固钢圈"与四个 C/D 端子，x 硬编码 `±2.76` / `±3.14`，而 GLB 里**已有** `Terminal_A~D`。

后果是三重：glTF Validator 验证的不是屏幕上画的东西；改 Blender 源不影响这些假件；`source.json` 的稳定节点合同被绕过。

**修复**：全部删除，并加一段清理逻辑移除历史残留节点。GLB 里本来就有 `Slider_Assembly`（含 `Slider_Carriage` / `Slider_Contact` / `Slider_Rod_Collar`）。

### 1.7 电动机：电池极性被画成 64px 斜体（P2，排版）

`+` / `−` 继承了磁极 N/S 的 `italic 800 64px` 字体，视觉上像装饰字形而不是电源极性。

**修复**：改为 30px 直立，并补 `textBaseline`。

---

## 2. 四处"唯一真源"名不副实

| 声明 | 实际 | 处置 |
|---|---|---|
| `docs/05 G3`：缓动必须显式选，`src/domain/easing.ts` 为真源 | `tools/storyboard/runtime.mjs` **另写一份** `easingValue()`；`src/domain/easing.ts` 只被自己的测试引用 | `runtime.mjs` 改为 `import { ease } from '../../src/domain/easing.ts'`（Node 24 原生加载 TS）。Animatic 从此用的是被测试覆盖的那一份，并加测试锁死 |
| `docs/02`：UI 不得重复计算物理 | 焦耳热渲染器自行重做 `∫I dt`，并硬编码 `ts = 6` | 漂移距离移入 `evaluateJoule` 的 `driftDistance` |
| 视觉语义一致 | 颜色按节目相对量归一化 | 拆 `heatFactor` / `heatLevel`（见 1.3） |
| 排版一致 | 三个 Canvas 各自写字体字符串，其中一个字体根本不存在 | `canvasFont()` 单一入口 + 构建期子集（见 §3） |

---

## 3. 字体：本轮最重要的翻案

**旧状态**：三个 Canvas 请求 `system-ui` 和 `"JetBrains Mono"`。后者从未安装，`ctx.font` 静默回退。结果同一部片子里，焦耳热的中文是宿主无衬线体、电动机是带衬线感字形。

**我最初的错误做法**：`pnpm add @fontsource/noto-sans-sc` 然后 `import '@fontsource/noto-sans-sc'`。

实测该包 **74.6 MB / 1905 文件 / 116 个 unicode-range 分片**。Vite 会全部纳入构建，且浏览器在**绘制时**才决定取哪几片——首帧可能拿到未加载完的字形。这是"加了依赖反而更不确定"。

**正确做法**：本片是**闭集**。渲染器能画的字符在构建期完全可知。

`tools/fonts/build-subset.py`：

1. 只从**画布可达**的源码（`*Canvas.tsx`、`domain/*.ts`）与镜头数据抽取字符；
2. 剥掉注释（`Q = Σ Iₖ² Rₖ Δtₖ` 里的 `ₖ` 不会被绘制，不该要求字体携带）；
3. 排除仅 DOM 文本（`App.tsx` 的品牌符号 `∿` 由浏览器渲染）；
4. 用 fontTools 子集化，Noto 需合并 `chinese-simplified` 与符号分片（`⇒ ∝ ∫ ≈ ≤ ≥` 在后者里）；
5. 产出 **6 个 woff2，约 700 KB**，替代 75 MB。

**门禁用覆盖而非字节比较**：fontTools 的 woff2 输出**非字节稳定**（内嵌 build counter 并重排表）。第一版用 `--check` 比哈希，结果刚构建完就报陈旧——一个永远报警的门禁没人会读。改为比较"已提交子集是否覆盖当前语料"，并新增 `src/ui/fonts.test.ts` 锁哈希与 `font-display: block`。

---

## 4. 是否应当彻底重构：不应

| 若重写会丢失 | 代价 |
|---|---|
| `examples/rheostat_golden_cases.json` 58 条黄金用例 + ADR-018 修的 A+B 拓扑缺陷 | 重新发现同类缺陷 |
| Blender `.blend` → GLB → 稳定节点名合同 + glTF Validator 过卡 | 资产重建 |
| `stage-frame` 唯一输出边界 + 两级 SHA256 批准 | 回到"截整页当视频" |
| 教学时钟纯函数契约（12 条测试含 seek/pause/resume 往返） | 回到墙钟驱动 |
| `closed-interval-end-hold` 采样合同 | 末帧重复/丢帧 |
| 本轮刚建立的因果编码与字体子集 | 重做一遍 |

**判据**：重写要能改善构图、运动、物理或媒体质量中的至少一项。逐项检查——不能。**收敛式重构的收益是真实的，重写的收益是零。**

---

## 5. 逐层复核（对照官方文档与社区实践）

| 层 | 是否最优 | 理由 |
|---|---|---|
| Vite 8（Rolldown 默认） | **是** | Rolldown 自 Vite 8 起为唯一默认打包器且已 stable；`@vitejs/plugin-react` v6 起用 Oxc，不再依赖 Babel |
| React 19.3 | **是** | 仅承载工作台；三个场景 `lazy()`，隔离正确 |
| Three.js r187 原生（不用 R3F） | **是** | r187 是当前最新，`WebGLRenderer` **未废弃**，与 `WebGPURenderer` 并行维护。WebGPU 在 2026 仍不宜作教学环境目标（Firefox 默认关闭、Safari 部分支持、教室老核显 `requestAdapter()` 常返 null）|
| Canvas 2D 手绘（不用 Pixi） | **是** | 焦耳热是粒子场、电动机是解析 2.5D；Pixi 换不到能力 |
| 手写物理（不用 Rapier/Matter） | **是** | 要的是教材级闭式模型，不是刚体动力学 |
| Blender→GLB→Validator | **是** | 教科书级；本轮补上"画面几何必须来自 GLB"这条此前被违反的规则 |
| Playwright 元素截图 + 状态驱动 | **是** | 确定性来自"这一帧何时算画完"，本仓用 `stateAt(t)` + `document.fonts.ready` 已有；Remotion 的 `delayRender` 语义值得继续借鉴 |
| Vitest + Playwright | **是，但 e2e 砍到单浏览器** | 见 §6 |
| FFmpeg CLI 逐帧 | **是** | 比 `ffmpeg.wasm` 快一个数量级；`ffmpeg-static` 停在 6.1 且 GPL，不用 |
| 单包（非 monorepo） | **是** | ~3.5k 行、单部署单元 |

**明确过时/错误项**：本轮无。上一轮记录的 `forceContextLoss`（正确，HMR 必需）、`preserveDrawingBuffer`（仅采样期需要）保持既有判断。

**修掉的一处工具链缺陷**：`package.json` 的链式脚本写死 `pnpm`。本机只有 `corepack pnpm`，于是 `pnpm storyboard:render` → `pnpm build && node ...` 直接失败。改为 `npm run build && ...`（`npm run` 在任何 Node 环境可用，脚本内容完全同源）。

---

## 6. 砍掉的部分

| 项 | 处置 | 理由 |
|---|---|---|
| e2e 的 chrome / edge 项目 | 27 条 → **9 条** | 同为 Chromium 引擎，对四类断言的独立失败模式为 0；R6 比例门禁要求最低充分层级。实测 5 分钟 → 39 秒 |
| `evidence/` 三浏览器重复截图 | 删 36 张（14.4 MB） | T01/T03/T04/T05/T06 的 chrome/edge 副本 |
| 内容相同的验收快照 | 删 9 份（8.0 MB） | 按 `screenshot-full.png` 哈希去重，保留每个哈希最早一份 |
| `deliverables/*.mp4,*.gif`（`release.json` = BLOCKED） | **移出版本库**（9.9 MB） | 仓库自己的规则说未定版不止于此；且这些是修复前的旧画面，恰在读者找成片的位置 |
| `storyboard/animatics/*.mp4` | gitignore | 可由 `shots.json` + 已批准关键帧重建 |
| `CONTENTS_AND_SHA256.json` 覆盖全仓 | 收窄到 **`references/`** | 与 Git blob 哈希重复，且把可重建产物纳入完整性契约 → 重拍会让完整性门禁失败 |
| `@fontsource/*` 运行时 import | 降为 **devDependency 原料** | 75 MB 不进产物；只用子集 |
| `HelixCanvas` 程序化几何 | **删除** | 见 1.6 |
| 双份缓动实现 | **合并** | 见 §2 |

**净效果**：`evidence/` 39.6 → 17.7 MB；`deliverables/` 10.3 → 0.5 MB；完整性清单 88 KB → 12 KB；e2e 27 → 9 条。

---

## 7. Build + Reuse + Integrate：值得吸收什么

详见 `docs/07`。要点：

**直接用的核心依赖**：React、Three.js、自托管字体子集。**制作期外部工具**：Blender、FFmpeg/ffprobe、Khronos glTF Validator、Playwright Chromium、fontTools。**只吸收算法/工作流、不引依赖**：

- **Remotion**：`useCurrentFrame` 的纯粹性约束（本仓由 `stateAt(t)` 等效实现）、`delayRender/continueRender` 的出帧阻塞语义。**不引入**：其许可非 OSI，且本仓镜头 = 物理状态 + Stage 合同，不是 React 树。
- **Motion Canvas**：逐帧推进、单一 GL 上下文、固定分辨率的渲染循环。**不引入**：npm 包 2024-12 停更。
- **Manim**：rate functions 表、`ValueTracker`（一个标量驱动多个对象）、`MoveAlongPath` 的弧长参数化。
- **PhET**：先列 misconception 再设计画面的流程；"同一颜色只表示一件事"——本仓"红色 = 教学路径 ≠ 发热"同构。
- **myPhysicsLab**：页面必须公示数学模型与近似条件（本仓 `assumptions`/`nonInferences`）。
- **CircuitJS1（GPL-2.0）**：**一行都不抄**。六端子变阻器只需图上串联求和，不需要 MNA。
- **2.5D 投影**：用正交/轴测而非透视，屏幕位移与世界位移严格线性，避免"匀速运动看起来变速"。

**明确不采用**：R3F/Drei、Pixi、物理引擎、`troika-three-text`（4 个静态拉丁字母用 `CanvasTexture` 即可）、`postprocessing`（112 KB，r187 内建）、`zod`（与现有 JSON Schema 双真源）、`ffmpeg-static`/`@ffmpeg-installer`（版本落后 + GPL）、`gifski`/`gifsicle`（AGPL/GPL）、GeoGebra（商用受限）、Desmos API（外部服务）。

**素材**：Poly Haven / ambientCG 为 CC0，但本项目器材可信度 80% 来自几何 + 灯光 + roughness 数值，不是贴图；引 PBR 贴图前需先证明"不用贴图会失真"。Khronos glTF-Sample-Assets **不是全 CC0**（逐模型各自许可）。

---

## 8. 验证

| 命令 | 结果 |
|---|---|
| `pnpm lint` | exit 0 |
| `pnpm typecheck` | exit 0（新增 `noUncheckedIndexedAccess`、`noImplicitOverride`、`noFallthroughCasesInSwitch`） |
| `pnpm test` | exit 0，**153/153**，13 文件 |
| `pnpm build` | exit 0 |
| `pnpm test:e2e` | exit 0，**9/9**，约 39 秒 |
| `pnpm validate:model` | exit 0，Khronos 0 errors / 0 warnings / 0 infos |
| `pnpm fonts:check` | exit 0，6 个 woff2 / 658 码位 |
| `pnpm verify:integrity` | exit 0，56 个 `references/` 文件 |
| `pnpm storyboard:render` | exit 0，19 帧 1920×1080 |
| `pnpm storyboard:animatic` | exit 0，5/12/12 s @ 12 fps |
| `pnpm storyboard:check` | **exit 1**（19 帧待人工批准，设计如此） |
| `pnpm export:media` | **exit 1**（门禁拦截，编码未开始，设计如此） |

新增/加强的测试：焦耳热 22 条（阶段划分、连续性、斜率比、`heatLevel` 单调、`driftDistance`）、缓动 18 条（含"工具真的 import 了源模块"）、字体 5 条。

**目视复核**：`joule-05-end` 显示 `Q = 104.0 J`，公式 `1²×2×4.0 + 2²×2×4.0 + 2²×4×4.0 = 104.0 J`，Q–t 曲线含两个折点；`motor-01-start` 铁芯在绕组内、电刷压在换向器上、电池回路闭合；`rheo-04` 接触片落到线圈上。

**状态：工程门禁 VERIFIED；设计审批 PARTIAL（19 帧 + 3 Animatic 待人工批准）。**

---

## 9. 未做与边界

1. **人工批准无法自动化**。`storyboard:approve` 必须由真实作者执行；自动化只能校验哈希与门禁。
2. **变阻器金属杆仍穿过滑片本体**。GLB 里 `Upper_Rod`（y = 1.72）与 `Slider_Rod_Collar` 同心，"杆从滑片内部穿过"的观感来自源资产几何，需在 Blender 中改 `build_rheostat.py` 的 `ROD_HEIGHT` / collar 半径并重建 GLB。这属于资产改动，超出本轮不触碰 `.blend` 的边界。
3. **变阻器三维镜头没有 A/B/C/D 端子标注与 A+C 电流路径**。需要 3D 内文字（`CanvasTexture` sprite）与路径折线，是独立镜头设计任务。
4. **`preserveDrawingBuffer: true` 常开**。仅 `readPixels` 采样需要，可在 render-only 模式下才开。
5. **`tsconfig.app.json` 仍把 `node` 类型注入浏览器侧**。测试文件与 `tools` 声明需要它；彻底分离需再拆一个 tsconfig 项目。

---

## 10. 回滚

本轮改动按切片撤销：

- **纯新增**：`tools/fonts/`、`src/ui/fonts/`、`src/ui/fonts.ts`、`src/ui/fonts.test.ts`、`tools/storyboard/runtime.d.mts`
- **主要改写**：`src/domain/joule.ts`、`src/render/JouleCanvas.tsx`、`src/render/MotorCanvas.tsx`、`src/render/HelixCanvas.tsx`、`src/scenes/JouleLesson.tsx`、`src/ui/tokens.ts`、`tools/storyboard/runtime.mjs`、`tools/storyboard/render-keyframes.mjs`、`tools/rebuild-integrity-manifest.mjs`、`playwright.config.ts`、`tsconfig.app.json`、`.gitignore`、`package.json`
- **删除**：`evidence/` 45 个重复文件、`deliverables/electricity/**/*.{mp4,gif}`（可从 `export:media` 重建）
- `references/` 与 `rheostat/` **无任何改动**

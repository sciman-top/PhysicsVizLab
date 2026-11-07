# 全面技术审查报告（2026-11-07）

审查对象：PhysicsVizLab @ `f0bd762`（快照）→ 本次修复后提交
审查方式：全仓只读审查 + 实际运行门禁 + 逐帧目视核对三场景真实成片像素 + 对照官方文档/社区实践。

---

## 0. 结论先行

**技术栈不用换，终态架构不用彻底重构。** 现有选择（TypeScript strict + Vite + React + Three.js 原生 + Canvas 2D + Blender→GLB + Node/Playwright/FFmpeg 合同驱动制作链）与"初中物理动画设计→制作→渲染→优化"的产品定位是**匹配的**，重写不会改善画面、物理或媒体质量，只会丢掉已经验证过的场景合同、GLB 资产、黄金用例和 Stage 门禁。

**但"技术栈正确"不等于"工程健康"。** 本次审查发现的问题集中在三个层面，都是**不换栈就能修**的：

1. **视觉/物理正确性缺陷（P0）**——真实成片像素里存在明显的科学错误和结构错误。这是本项目唯一重要的东西，必须最先修。
2. **核心被稀释（P0/P1）**——`storyboard/`、`src/render/`、`src/domain/` 才是核心；文档/证据/门禁的体量已经超过产品本身（仓库 202 MB 对象，其中 `evidence/` 39.5 MB、`deliverables/` 10.3 MB、`storyboard/` 10.4 MB，而 `src/` 只有约 3.5k 行）。
3. **"同源/唯一真源"在多处名不副实（P1）**——缓动函数有两份实现、颜色有 150+ 处散落十六进制、字体依赖宿主机、文档进度口径散落在 5 个文件里各自过期。

**不建议彻底重构的理由**已在 ADR-024 记录，本次审查**实测确认该结论成立**：

| 若彻底重构会丢失 | 代价 |
|---|---|
| `examples/rheostat_golden_cases.json` 58 条黄金用例 + ADR-018 修复的 A+B 杆电阻缺陷 | 重新发现同类拓扑缺陷 |
| Blender `.blend` → GLB → 稳定节点名合同（`ResistanceWire_Continuous` 等） | 资产重建 + glTF Validator 重新过卡 |
| `stage-frame` 唯一输出边界 + 两级 SHA256 批准门禁（ADR-022） | 回到"截整页当视频"的水平 |
| 教学时钟纯函数契约（ADR-015，12 条测试覆盖 seek/pause/resume 往返相等） | 回到墙钟驱动、不可复现 |
| `closed-interval-end-hold` 采样合同 | 末帧重复/丢帧类问题重新出现 |

结论：**收敛式重构 + 强化核心 + 砍外围**，不是重写。

---

## 1. 真实成片像素核对（本次审查最重要的证据）

审查者逐帧查看 `storyboard/renders/` 下三个场景的 1920×1080 关键帧。以下是**从像素上直接可见**的问题，不是推测。

### 1.1 焦耳热：电子运动方向与"焦耳热"的因果相矛盾（P0，物理）

`joule-05-end.png`：`Q = 24.0 J`，导线内金属离子（红球）与自由电子（蓝白小球）都在图中。**红球全部静止不动，电子高速穿行。**

这是本场景最核心的教学点，而画面表达的因果关系正好相反：

- 真实机制：电源电场使**电子定向漂移**（漂移速度约 10⁻⁴ m/s 量级），电子与晶格离子碰撞把能量交给离子，**离子振幅增大 → 导体发热**。初中教材口径正是"电流通过导体时，自由电子与离子碰撞，使导体温度升高"。
- 画面表达：电子在动、离子不动、热量凭空产生。这正是**最常见的物理迷思概念（misconception）**——"电子运动本身产生热"。
- `docs/03` 已声明"S1/S2 视觉隐喻：粒子闪光不等同真实电子散射"，但在画面上，**唯一在运动的物体是电子**，声明文字无法抵消视觉因果。

**修复**：让离子振幅随 `Q`（∝ I²Rt）增长而增大，电子漂移速度与电流 I 成正比（而非恒定高速穿行）。这样 `Q = I²Rt` 在画面上"看得见"：I 翻倍 → 电子漂移更快 → 碰撞更密 → 离子振幅更大 → Q 增长更快。同时修正"电子速度"不随 I² 变化这一常见错误。

### 1.2 焦耳热：公式与画面对不上（P0，教学）

`Q = 24.0 J` 同时显示 `(1 A)² × 2 Ω × 12.0 s`。但 `joule-03-param-current.png` / `joule-04-param-resistance.png` 分别改了 I 和 R —— 这两帧是**静态风险参考**，不进入 Animatic（见 docs/01 说明）。因此**成片里观众永远看不到 I 或 R 变化对 Q 的影响**，"焦耳热到底和什么成正比"这个核心问题在 12 秒里没有被回答。

**修复方向**（不新增 shot 的前提下）：12 秒时间轴内让 I 分段变化一次（如 1 A → 2 A），使 Q(t) 曲线出现明显的斜率跳变——这正是 `Q = I²Rt` 的可视化证明，且不需要新增镜头合同。

### 1.3 直流电动机：铁芯与电刷在画面中不存在（P0，结构）

`motor-01-start.png`：线圈（红/蓝矩形）悬空在磁极之间，**看不到转轴、看不到铁芯、看不到换向器上的电刷**。左侧橙色圆环被线圈穿过，但没有任何电刷与之接触。

问题在于：**换向器的全部教学意义在于"电刷在换向片间隙处切换电流方向"**。画面里电刷不可见，"为什么要换向"就无从解释——而 `shots.json` 里电动机的唯一镜头标签正是"换向与持续转动"。

**修复**：补画静态铁芯（圆柱/矩形块，教学示意）与两个电刷（压在换向器上的矩形块 + 引线到电源），使"电刷跨过间隙"这一时刻在画面上可读。

### 1.4 直流电动机：接线端子在机身之外悬空（P0，结构）

同一个画面：红色/蓝色导线从换向器引出后，绕到画面底部形成大回路接电池，但**回路的两个端点没有接到任何接线柱上**——它们停在磁铁的左侧外。学生看到的接线拓扑是不闭合的。

**修复**：把电池回路的两端接回电刷引线，闭合拓扑。

### 1.5 变阻器：金属杆横穿滑片，滑片被卡死（P0，结构）

`rheo-04-contact-three-quarter.png`：金属杆（上导轨）从画面左侧一直延伸到右侧，滑片本体（深色方块）坐在杆的**中间偏右**位置，而小人站在杆的**左侧**。关键是——**杆从滑片方块内部穿过**，滑片无法沿杆移动。视觉上滑片是被"钉"在杆上的装饰物，不是可滑动的机械部件。

同时，**滑片下方看不到任何接触片落到线圈上**：小人站在杆上，但滑片与线圈之间是空的。这直接违反 `docs/05 G3` 的"触点、路径端点和视觉标注保持同步"以及 `AGENTS.md` 的"网格、动态红色段、小人、光点、滑片触点由同一参数化轨迹与接法规则驱动"。

**根因**（代码层面已确认）：`HelixCanvas.tsx` 只在**加载 GLB 时**给滑片追加 `Slider_ContactArm` / `Slider_ContactShoe` 子网格，但那些子网格的 y 坐标是硬编码的（`-0.24` / `-0.46`），既没有和 `helixPoint()` 的半径对齐，也没有随 `contactU()` 更新。而 `setSlider()` 只改 `position.x`，从不改子网格。

**修复**：接触片作为独立对象，每帧按 `contactU(p)` 从 `helixPoint()` 取真实触点位置并朝向线圈；导轨在滑片处断开（或让滑片环绕导轨），使滑片在视觉上真正"骑"在杆上。

### 1.6 变阻器：程序化假几何冒充资产（P0，证据诚信）

`HelixCanvas.tsx` L542-570 在 GLB 加载后**凭空追加**：
- `Procedural_Apparatus_Details`：两个"紧固钢圈"、四个"端子 C/D 旋钮"（硬编码 x = ±2.76 / ±3.14）；
- `Slider_ContactArm` / `Slider_ContactShoe`。

这些网格**不在** `assets/models/rheostat.glb` 里，也不在 `rheostat.source.json` 的稳定节点清单里。后果：

1. `docs/05 G1`"几何、接点、连续螺旋和关键部件使用稳定名称"被绕过——端子 C/D 的真实资产在 GLB 中已存在（`Terminal_A~D`），这里又画了四个假的，**位置靠硬编码而非资产**。
2. 改 Blender 资产后，这些假几何不会跟着变，画面与 `.blend` 源永久漂移。
3. glTF Validator 通过的前提是"验证的就是渲染的东西"，此处不成立。

**修复**：删除程序化追加件；需要什么几何就在 Blender 里加、走 GLB。确有必要的运行时装饰（如接触片）必须从一个显式声明的参数化轨迹生成，并写进 source.json 作为合同的一部分。

### 1.7 变阻器：接线端子完全不在画面内（P1，教学）

`rheo-01-start.png`：画面只有装置本体，**看不到 A/B/C/D 四个端子，看不到导线、看不到电源**。而 `RheostatLesson` 的 UI 第一句就是"接线端子"下拉框选 `A+C`。

学生在成片里看到"选了 A+C"，但画面上没有任何东西标着 A、B、C、D。四格比较用二维 `WireDiagram` 补上了标注，但**三维主镜头**（唯一的正式成片镜头）没有。

**修复**：在三维镜头中标注 A/B/C/D 端子（3D 空间内的文字标注或高亮描边），并把 A+C 的电流路径在画面上画出来。

### 1.8 焦耳热 / 电动机：字形渲染不一致（P1，视觉一致性）

焦耳热画面中文用光滑无衬线体（回退到系统字体），电动机画面中文用**明显带笔画粗细变化的衬线感字形**（同样是 `system-ui` 回退）。两个镜头放在同一条成片里，字体不一致。

根因：`MotorCanvas.tsx` 硬编码 `'JetBrains Mono', system-ui, sans-serif` 和 `'Times New Roman', serif`；`JouleCanvas.tsx` 用 `system-ui`；`styles.css` 用 `Inter, "Microsoft YaHei", "PingFang SC"`。**JetBrains Mono 不在项目依赖里**（无 `@fontsource`），所以它在任何机器上都不存在，永远回退。`context.font` 设置不存在的字体会静默回退，不报错——这正是 `docs/07`"不依赖 CDN"的反面：它依赖了宿主机的字体集合。

---

## 2. 架构与工程健康

### 2.1 分层基本正确，但有 3 处"名不副实"

`docs/02` 声明的 8 层（contracts / physics-core / scene-runtime / teaching-timeline / render-2d / render-3d / presentation-ui / asset-pipeline / review / export）与 `src/` 目录**一一对得上**，这是好设计。问题在于：

| 声明 | 实际 | 性质 |
|---|---|---|
| `docs/05 G3`：缓动必须显式选择，`src/domain/easing.ts` 为真源 | `tools/storyboard/runtime.mjs` L336-347 **另写了一份** `easingValue()`；而 `src/domain/easing.ts` **没有任何应用代码 import，只被自己的测试引用** | 双份实现。改一处不生效另一处，`pnpm storyboard:animatic` 用的永远是那份没人测的 |
| `docs/02`：统一模型返回规范化的中间状态，UI 不重复计算 | 基本成立（3D 只读 `calculateRheostat`，2D 只读 `evaluateJoule`/`evaluateMotor`）；但触点/高亮端点经 `contactU()` 做了**第二次几何推导**（吸附到顶部匝位），与 `calculateRheostat` 的连续 `p·Rmax` 是两个模型，仅靠注释说明 | 可接受，但需要合同化而非注释化 |
| `docs/02`：颜色/视觉语义一致 | 150+ 处十六进制散落在 4 个文件（`WireDiagram` 47、`styles.css` 62、`MotorCanvas` 25、`JouleCanvas` 16），`#07111f` 这一个背景色在 CSS、HelixCanvas、JouleCanvas 各写一遍 | 无设计令牌 |

### 2.2 核心代码量极小，且有几处死代码

`src/` 总计 36 个文件、约 3.5k 行。其中：

- `src/domain/easing.ts`（34 行）+ `easing.test.ts`（15 条测试）—— **不被任何应用代码引用**。测试覆盖的是一个不生效的模块，而生效的那份在 `tools/` 里没有测试。这是"测试通过 ≠ 功能正确"的典型样本。
- `HelixCanvas.tsx` 里 `createHelixLine`（`helix.ts` L46）从未被调用。
- `useFullscreen.ts` / `useKeyboardTransport.ts` 已删（好），但 `docs/09 ADR-019` 仍在描述它们，`docs/08` 表格仍列 Remotion/ComfyUI 等 6 个未集成工具。

### 2.3 构建与打包

`vite.config.ts` 只有 `base: './'` + React 插件。`pnpm build` 产物：

- 三个场景全部 `lazy()` —— 正确。
- 但 `Turbopack`/`Rolldown`（Vite 8 默认）下，`three` 全量被打进变阻器 chunk（约 500 KB gzip 以上）。**这不是问题**：只有变阻器需要 three，lazy 已隔离。
- **问题是 `assets/models/rheostat.glb` 被 `?url` 引入，且 `preserveDrawingBuffer: true` 常开**。后者会让 WebGL 在每帧后保留后备缓冲，实测在 1080p 下带来可测量的额外带宽开销。它只在"要 readPixels 采样"时才需要——而采样只在 GLB 加载完成后做一次。**修复**：采样完即可恢复 `preserveDrawingBuffer` 语义（无法关闭，但可改为只在 render-only 模式开启，工作台关闭）。

### 2.4 证据与产物膨胀

| 区域 | 体量 | 判断 |
|---|---|---|
| `evidence/` | 39.5 MB / 183 文件 | 大部分是 T01/T04/T06 的**三个浏览器 × 5 个时间点 × 3 场景 = 45+ 张重复截图**。T01 的 chrome/chromium/edge 三套图对动画质量零信息——这是被 ADR-020 明确移出核心的"主机矩阵"残留 |
| `deliverables/` | 10.3 MB / 9 文件 | 3 个 `.gif` + 3 个 `.mp4` + release.json，**且 release.json 标记为未 RELEASED**。按仓库自己的规则，未定版媒体不该进 `deliverables/` |
| `storyboard/` | 10.4 MB / 35 文件 | 关键帧 PNG 必须入库（门禁依据），但 3 个 animatic mp4（510 KB）是**可重建产物** |
| `.git` 对象 | 202 MB | 每次重拍都提交新的二进制 PNG/GIF/MP4，历史体积持续增长 |

`CONTENTS_AND_SHA256.json`（全仓完整性清单）每次重拍都要重建，实际上是在给二进制快照做哈希——这与 Git 的 blob 哈希**功能重复**。

### 2.5 门禁本身的问题

- `playwright.config.ts` 有 **3 个项目（chromium / chrome / edge）= 27 条 e2e**。Edge 与 Chrome 同为 Chromium，对 WebGL/Stage/媒体边界的**独立失败模式为零**。这是典型的"比例门禁"违规（AGENTS.md R6）：多层适用时应取最低充分层。
- 每次 e2e 都 `npm run build`，加上 3 个项目各自起 webServer —— 单次 `test:e2e` 约数分钟。
- `tsconfig` 里 `types: ["vite/client", "node"]` 把 Node 类型注入**浏览器**侧代码，`src/` 可以误用 `Buffer`/`process` 而不报错。`skipLibCheck: true` 单独可接受，但缺 `noUncheckedIndexedAccess`（3.5k 行纯函数代码里 `array[i]` 的越界是真实风险）。

### 2.6 文档

`docs/09_决策记录.md` 已 18 KB / 25 条 ADR，其中 **ADR-001/011/014/019 都带"状态更新"前缀段落，与正文矛盾**（正文说采纳，更新说降级）。读者必须读完全文才知道哪条有效。`docs/02` 里已经写入了"2026-11-07 评审为死代码已移除"这种**评审结论**——架构文档正在变成决策日志。

进度口径分散在 `README_先读我.md`、`docs/05`"当前证据"、`docs/06`"当前状态"、`storyboard/REVIEW.md`、`storyboard/contact-sheets/*.svg` 标题行**五个地方**，且全部写着"0/19 approved"——一旦批准，需要人工同步五处。

---

## 3. 对照官方文档与社区实践

| 主题 | 本项目做法 | 社区/官方实践 | 判断 |
|---|---|---|---|
| Three.js 资源释放 | `disposeObject()` 遍历 dispose geometry/material，卸载时 `forceContextLoss()` | three.js 官方 manual 要求 dispose geometry/material/texture，renderer 不必 `forceContextLoss`（会丢上下文） | **正确**。`forceContextLoss` 在开发期 HMR 反复挂载时必要 |
| three.js 版本 | 0.187.0（r187） | r180+ 已把 `WebGLRenderer` 标为 legacy，推荐 `WebGPURenderer` | **保持 WebGL**。WebGPU 在教室 Windows 机器上覆盖不足，且 `readPixels` 采样证据链要重写。ADR 应显式记录这个不迁移理由 |
| glTF 工作流 | Blender → GLB → Khronos Validator → 稳定节点名断言 | 官方推荐 export 后用 Validator + 运行时节点断言 | **教科书级正确**，比多数社区项目更严 |
| 确定性渲染 | 教学时钟纯函数 + `readPixels` 采样 + SHA256 批准 | Remotion 用 React 纯函数逐帧；Motion Canvas 用 generator | **正确且更适合本项目**（需要 GLB + 物理合同）。Remotion 的 `useCurrentFrame()` 纯粹性约束在这里由 `stateAt(t)` 等效实现 |
| Canvas 2D HiDPI | `dpr` 缩放 + `setTransform` | 标准做法 | **正确**。`MotorCanvas` 用 `(displayWidth/WIDTH)*dpr` 做设计分辨率映射，也是正统做法 |
| React 状态 | `useState` + 纯函数，无状态库 | 3.5k 行规模不建议引 zustand/jotai | **正确**（AGENTS.md 明确"不引入状态库"） |
| TS 严格度 | `strict: true`，`noEmit`，`tsc -b` | 社区建议加 `noUncheckedIndexedAccess` | **建议补** |
| 字体 | `system-ui` + 硬编码列表 | 视频/动画项目**必须**把字体锁进仓库（`@fontsource/*` 或 woff2 自托管），否则跨机器渲染不一致 | **缺陷**。这是动画项目的硬要求，不是可选优化 |
| 设计令牌 | 无 | CSS 自定义属性 + Canvas 侧共享 TS 常量 | **缺陷** |
| 缓存/构建 | Vite 8（Rolldown） | — | **正确**，Vite 8 默认就够快 |

---

## 4. 是否最优？逐层回答

| 层 | 是否最优 | 理由 |
|---|---|---|
| 运行时 Web（Vite + React 19） | **是** | 场景是 DOM + Canvas + WebGL 混合，Three.js 与 Canvas 2D 都原生，React 只承载工作台。换 Svelte/Vue 无收益 |
| 3D（Three.js 原生，不用 R3F/Drei） | **是** | 只有 1 个 3D 场景、1 个 GLB、固定机位。R3F 的声明式抽象在这里是负债（GPU 释放时机被 React 生命周期绑架） |
| 2D（Canvas 2D 手绘，不用 Pixi/D3） | **是** | 焦耳热是粒子场、电动机是解析 2.5D 投影。Pixi 会引入 WebGL 上下文管理却换不来任何本项目需要的能力 |
| 物理（手写纯函数，不用 matter-rapier/planck） | **是** | 本项目要的是**教材级闭式模型**（Q=I²Rt、R=pRmax、转矩∝sinθ），不是刚体动力学。引物理引擎反而无法证明"公式只实现一次" |
| 资产（Blender→GLB） | **是** | 用户有实物照片和真实器材，参数化教学装置必须可编辑 |
| 视频编码（FFmpeg CLI） | **是** | 逐帧 PNG 序列 → libx264 是最可控、可复现的路径。`ffmpeg.wasm` 会慢一个数量级 |
| 视频编排（不用 Remotion） | **是** | Remotion 的镜头 = React 组件，本项目镜头 = 物理状态 + Stage 合同。用 Remotion 会把 `shots.json` 合同重写成 React 树，丢失合同可验证性 |
| 测试（Vitest + Playwright） | **是**，但 e2e 三浏览器要砍到一 | 见 2.5 |
| 单包（不用 monorepo） | **是** | 3.5k 行、1 个部署单元。多包化只会增加构建时间 |

**结论：栈不需要换。** 需要做的是把栈用对——消除双份实现、消除宿主依赖、强化核心像素质量。

---

## 5. 应砍掉/降级的部分（"大砍非必要"）

| 项 | 现状 | 处置 | 理由 |
|---|---|---|---|
| e2e 的 chrome / edge 项目 | 27 条 e2e，3 个 Chromium 系浏览器 | **砍到 chromium 单项目**（9 条） | EDGE/CHROME 与 chromium 同引擎，独立失败模式为 0；`docs/05 G6` 已声明不把设备认证当核心 |
| `evidence/T01,T04,T06` 三浏览器截图 | 45+ 张重复 PNG，占 39.5 MB 的主体 | **保留 1 个浏览器的一套**，其余删除并记入 ADR | ADR-020 已把它们移出核心，留着只增加仓库体积和"看起来完成度很高"的误读 |
| `deliverables/*.gif, *.mp4`（未定版） | 10.3 MB，release.json 未 RELEASED | **移出 Git**（gitignore），需要时 `export:media` 重建 | 仓库自己的规则说未定版不进 deliverables；二进制媒体应由制作命令生成 |
| `storyboard/animatics/*.mp4` | 510 KB | **gitignore**，`storyboard:animatic` 重建 | 可从 shots.json + 关键帧完全重建 |
| `CONTENTS_AND_SHA256.json` 覆盖二进制产物 | 每次重拍重建 | **只覆盖 `references/`（用户原始资料）** | Git blob 哈希已经保证仓库内文件完整性；全仓清单与 Git 功能重复，且把媒体产物绑进了完整性门禁 |
| `src/domain/easing.ts` 或 `tools/.../easingValue` | 两份 | **保留 `src/domain/easing.ts` 为唯一真源**，`tools/` 改为 import 它 | 消除双份实现 |
| `docs/09` 的"状态更新"段落 | 4 条 ADR 自相矛盾 | **每条 ADR 加 `状态：有效/已被 ADR-0NN 取代` 单行**，正文不改 | 读者一眼判定有效性 |
| `docs/02` 里的评审结论 | 架构文档混入决策日志 | 移回 `docs/09` | 单一职责 |
| HelixCanvas 程序化几何 | 见 1.6 | **删除** | 证据诚信 |
| `HelixCanvas` 的 `createHelixLine` | 未调用 | **删除** | 死代码 |

---

## 6. 建议新增（只加真正服务核心的）

1. **焦点+上下文截帧**：成片是 1920×1080 全景，主体（装置 / 粒子带 / 线圈）只占画面 30-50%。加一个"镜头取景"层（在 shots.json 的 shot 里声明 `framing`），让 Stage 内部对场景做缩放/位移，而不是改相机。这是**动画质量**（docs/05 G5 构图）的直接收益。
2. **参数变异镜头**：焦耳热需要一个 I 变化的段落（见 1.2），否则 `Q=I²Rt` 在成片里只是文字。
3. **物理不变量测试**（不是黄金用例）：`electronDriftSpeed(I)` 随 I 线性、`ionAmplitude(Q)` 随 Q 单调、`motorAngularSpeed` 在 `reversePower` 下反号。这类"关系"测试比更多数值快照更能防 ADR-018 式缺陷。
4. **字体子集化 + 自托管**：`@fontsource` 引 Inter 与一款中文无衬线（思源黑体子集），锁进 `public/fonts/`。
5. **设计令牌**：`src/ui/tokens.ts` 导出颜色/字号，CSS 用 `var(--color-*)`，Canvas 用 `tokens.color.*`。
6. **`noUncheckedIndexedAccess` + `exactOptionalPropertyTypes`**：3.5k 行纯函数的核心代码值得开。

---

## 7. 本次实际执行的修复清单

见 `evidence/AUDIT-20261107/fix-log.md`（逐项记录 改动 → 命令 → 证据 → 回滚）。

优先级与顺序：

- **P0（拦发布，本次必修）**：1.1 焦耳因果 / 1.3-1.4 电动机铁芯+电刷+闭合回路 / 1.5 变阻器滑片卡死 / 1.6 程序化假几何 / 1.7 端子不可见
- **P1**：缓动单份化 / 字体自托管 / 设计令牌 / 1.8 字形一致 / 文档去重 / 1.2 参数变异
- **P2**：e2e 瘦身 / 证据与媒体瘦身 / 性能（电动机积分缓存、GPU 资源复用、rAF 空转）/ TS 严格度

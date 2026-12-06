# PhysicsVizLab · 物理动画设计制作实验室

当前版本：`0.9.3`（2026-12-06）

**核心定位**：面向物理内容作者与技术型动画制作者的代码/合同驱动初中物理动画设计、制作、渲染与优化管线；教师和学科专家参与科学与视觉评审。正式交付采用同源双形态 HTML（多文件 `dist/` + 统一离线合集 `deliverables/PhysicsVizLab合集/`：轻量按需目录壳 `index.html` + 独立单课离线 HTML，ADR-041/044/045/047/048）与独立课堂交互发布轨道（ADR-042，课堂设备实测独立验收、不阻断媒体制作主链）。

## 当前动画资产

- 滑动变阻器：Blender/GLB 真 3D、连续螺旋、有效段、光点/小人路径、透视、四格比较。
- 焦耳热：确定性二维动画，可调 I、R 与教学时间。
- 直流电动机：2.5D 解释动画、手动换接、B/I/F 图层。
- 三个场景从同一个 canonical 16:9 Stage 生成关键帧、Animatic 与最终媒体；默认时长为 5/12/12 秒。

## 核心制作顺序

每个镜头必须先形成一组真实渲染的关键帧，再进入运动制作：

`设计意图/分镜 → 关键帧渲染 → 人工审查与批准 → 低帧率 animatic → 运动/镜头优化 → 正式逐帧媒体`

关键帧必须由同一渲染器、同一资产和同一场景状态生成，不能用 AI 概念图或手绘图代替。未批准或批准已失效的关键帧不得作为正式动画参考；关键帧审查构图、结构、标注、遮挡和信息密度，animatic 再审查节奏、漂移、抽搐和镜头连续性。

关键帧分两类，批准前必须分清：

- **成片帧**：在 `storyboard/shots.json` 的 `anchors` 里声明成片时间轴位置，且**参数与 `setup` 一致**。批准它等于为成片画面背书。
- **审查帧**：故意取参数极值（滑片 0/0.25/0.5/0.75/1、B+C、A+B、C+D 等），用来暴露只在特定状态才出现的缺陷。成片只跑 `setup` 一条轨道，所以它们在成片里没有对应画面。

`storyboard:render` 不再依赖作者声称，而是**把成片轨道驱动到锚点时刻，逐项比对场景自己发布的状态**，打印 `still=… film=…`：

```
[STORYBOARD] anchors: 2/10 frame(s) actually shown by the "rheostat-path" film; review-only: rheo-01-start, … 
```

当前实测锚点与批准状态以 `storyboard/REVIEW.md` 及 `evidence/storyboard/*-gate.json` 回执为准，不在此处重复记账。

要让某个审查帧真正进入成片，先扩展 shot 合同（多轨或多 shot 或改 `setup`），再批准——批准一个 still 与 film 不一致的帧，只会给成片背书上没画过的画面。

## 核心质量

- 镜头是否清楚、克制、能解释当前物理问题。
- 构图、图层、颜色、标注和注释是否避免歧义。
- 路径、滑片、小人和光点是否来自同一几何与教学时钟。
- 物理模型是否通过黄金用例与边界测试。
- 在锁定的 Playwright/Chromium、自托管字体、Node 与 FFmpeg 环境中，相同 seed、参数和时间点能否重建相同画面与媒体；跨操作系统/GPU 的像素一致性不作无证据承诺。
- 画面是否承担了它要解释的因果：公式与读数同源、视觉编码随绝对物理量单调、镜头主题能在画面里被观察（docs/05 G8）。
- 关键帧与 Animatic 的批准是否仍对应当前构建；过期批准必须阻断发布。

## 工程命令

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm dev
corepack pnpm lint              # 含分层边界规则（render/ 不得 import ui/）
corepack pnpm typecheck
corepack pnpm test
corepack pnpm deadcode          # knip：未被引用的文件 / 导出 / 依赖
corepack pnpm build
corepack pnpm build:deliverables  # 一键生成统一离线合集（deliverables/PhysicsVizLab合集/，ADR-044/045）
corepack pnpm build:catalog       # 单独重建合集目录壳（deliverables/PhysicsVizLab合集/index.html）
corepack pnpm test:e2e
corepack pnpm validate:model      # 校验媒体轨正式 rheostat.glb
corepack pnpm validate:model:v3   # 校验课堂轨 V3 候选 rheostat-v3.glb（含版权与铭牌材质绑定）
corepack pnpm validate:model:dc-motor # 校验课堂轨 3D 直流电动机 dc-motor.glb（含版权与电源面板铭牌）
corepack pnpm verify:lesson:rheostat # 校验 V3 模型 + 重建交付 + 捕获 6 模式实测 Contact Sheet
corepack pnpm verify:integrity    # 校验 references/ 只读原始资料 SHA256
corepack pnpm fonts:build         # 画布文案变更后重建自托管字体子集
corepack pnpm fonts:check         # 画面文案变化后必须通过（字体子集覆盖当前语料）
corepack pnpm storyboard:render
corepack pnpm storyboard:list
corepack pnpm storyboard:approve approve <scene> <frame-id> --by "作者"
corepack pnpm storyboard:check
corepack pnpm storyboard:animatic
corepack pnpm storyboard:animatic:list
corepack pnpm storyboard:animatic:approve <scene> --by "作者"
corepack pnpm storyboard:animatic:check
corepack pnpm storyboard:filmstrip   # 从 Animatic 抽 18 格概览（审查辅助，非证据）
corepack pnpm export:media
```

环境要求：Node ≥ 22.18（制作脚本经 Node 原生类型剥离直接导入 `src/domain/*.ts`，见 `engines`）；FFmpeg/ffprobe 在 PATH 或经 `FFMPEG_PATH`/`FFPROBE_PATH` 指定。

审查产物：

- 关键帧：`storyboard/renders/<scene>/*.png`
- Contact Sheet：`storyboard/contact-sheets/<scene>.png`（自包含，用于审查与分享）与同名 `.svg`（可编辑，仅在 `storyboard/` 内可显示图片）
- Animatic：`storyboard/animatics/<scene>-animatic.mp4`

`export:media` 会先重建当前关键帧和 Animatic。任一待审、驳回或过期都会阻断；历史批准不能为当前源码或资产背书。

## 目录

- `src/domain/`：纯函数物理与教学状态。
- `src/render/`：2D/2.5D/3D 动画表现。
- `src/runtime/`：教学时钟、水印可见性存储与场景状态发布（`useStageMetrics` → `storyboard:render` 的断言来源）。
- `src/contracts/`：scene.json ↔ scene.schema 校验（Ajv）与镜头合同校验。
- `src/scenes/`：场景组件与 manifest 桥（scene.json → 运行时常量）。
- `src/design/fonts/`：自托管字体子集（`tools/fonts/build-subset.py` 生成，勿手改）。
- `scenes/`：版本化场景合同（scene.json）。
- `assets/models/`：Blender 源、GLB、导出参数与稳定节点名。
- `assets/nameplates/`：受版本控制的 3D 教具铭牌与主体表面署名源图（由 `tools/models/render-nameplates.py` 确定性生成，建模脚本缺失即硬失败）。
- `CONTENT_LICENSE.md`：双层许可边界说明（代码 `MIT` 见 `LICENSE`，原创 3D 资产与教学动画内容 `CC BY-NC-SA 4.0`）。
- `tools/media/`：逐帧 MP4/GIF 制作链。
- `tools/fonts/`：字体子集化构建脚本。
- `storyboard/`：镜头合同、关键帧声明、批准记录和 animatic 数据。
- `tools/storyboard/`：关键帧/animatic 渲染与批准门禁 CLI（`lib/` 为共享的子进程、CLI 解析、批准状态机与捕获宿主模块）。
- `evidence/`：关键帧、Animatic、媒体和工程门禁证据；课堂轨证据按 ADR-042 另立任务书目录（如 `evidence/T12/`），不混入媒体证据。e2e 的调试截图落在被忽略的 `test-results/`，不会写入本目录。
- `deliverables/electricity/`：候选媒体；只有关键帧、Animatic 两级批准后通过 `export:media` 生成并有 `release.json`=`RELEASED` 标记的文件才可称为定版媒体。
- `references/`：用户原始资料，只读。

主线只关注动画设计、关键帧、资产、运动、镜头和媒体质量。统一离线合集与独立单课 HTML 是正式交付形态之一（ADR-041/044/045，`corepack pnpm build:deliverables`）；课堂触控、投影、指定主机与真实课堂学习效果不是媒体制作主链的阻断项，自 ADR-042 起作为**独立课堂交互轨道**另立任务书、单独取证与声明（无真机实测只阻断对应机型声明）。历史证据只作背景，不代表当前版本的完成状态。人工批准必须由真实作者完成，自动化只能校验哈希和门禁，不能代签。

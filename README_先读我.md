# PhysicsVizLab · 物理动画设计制作实验室

当前版本：`0.3.2`（2026-11-07）

**核心定位**：面向教师和物理内容创作者的初中物理动画设计、制作、渲染与优化工具。交互播放器和离线包是预览/发布辅助，不是项目的主要目标。

## 当前动画资产

- 滑动变阻器：Blender/GLB 真 3D、连续螺旋、有效段、光点/小人路径、透视、四格比较。
- 焦耳热：确定性二维动画，可调 I、R 与教学时间。
- 直流电动机：2.5D 解释动画、手动换接、B/I/F 图层。
- 三个场景均可生成 60 帧、1920×1080、30 FPS 的 MP4 与 GIF。

## 核心质量

- 镜头是否清楚、克制、能解释当前物理问题。
- 构图、图层、颜色、标注和注释是否避免歧义。
- 路径、滑片、小人和光点是否来自同一几何与教学时钟。
- 物理模型是否通过黄金用例与边界测试。
- 相同 seed、参数和时间点能否重建相同画面与媒体。

真实课堂、教师触控、投影距离、最低配教室 GPU、学习前测后测不再是核心门禁；需要时可以另行收集反馈，但不阻塞动画制作。

## 工程命令

```powershell
corepack pnpm install --frozen-lockfile
corepack pnpm dev
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
corepack pnpm test:e2e
corepack pnpm validate:model
corepack pnpm export:media
```

仅当需要分发预览包时：

```powershell
corepack pnpm package:offline
corepack pnpm test:offline
```

## 目录

- `src/domain/`：纯函数物理与教学状态。
- `src/render/`：2D/2.5D/3D 动画表现。
- `src/runtime/`：教学时钟与场景生命周期。
- `scenes/`：场景合同与动画流程。
- `assets/models/`：Blender 源、GLB、导出参数与稳定节点名。
- `tools/media/`：逐帧 MP4/GIF 制作链。
- `tools/acceptance/`：浏览器与资源诊断，不是产品核心。
- `deliverables/electricity/`：三场景媒体成品。
- `references/`：用户原始资料，只读。

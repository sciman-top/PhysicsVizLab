# 动画核心收口证据（2026-11-07 历史快照）

> **历史归档提示**：本文件记录 2026-11-07 首次收口时的 19 帧待审基线。后续已扩至 21 帧并产出 PNG/SVG Contact Sheet，当前实时批准与门禁状态请以 `storyboard/REVIEW.md`、`evidence/storyboard/keyframe-gate.json` 与 `evidence/storyboard/animatic-gate.json` 为准。
> 2026-12-05 清理：同目录旧 `animatic-samples/`（9 张零引用样张，2026-11-07 生成，可由 `pnpm storyboard:animatic` 重建）已归档至本机 `_external/evidence-archive-20261205/evidence/storyboard/animatic-samples/` 并移出 Git。

- 日期：2026-11-07（Asia/Shanghai）
- 目标：强化“动画设计/制作/渲染/优化”，删除课堂设备、全屏与固定 60 帧等非核心路径。
- 状态：工程制作链 `VERIFIED`；设计审批 `PARTIAL`，等待作者查看关键帧和 Animatic。

## 已落地

| 项 | 结果 |
|---|---|
| Canonical Stage | 16:9，默认 1920×1080，`data-testid="stage-frame"` |
| Render-only | `?render=1&scene=<id>`；工作台控件不进入画面 |
| 场景注册 | `rheostat / joule / dc-motor`；焦耳热补齐 `scene.json` |
| 镜头合同 | `storyboard/shots.json` + `shots.schema.json` |
| 关键帧 | 19 帧，1920×1080；批准绑定当前 PNG SHA256 |
| Contact Sheet | 三场景 SVG，位于 `storyboard/contact-sheets/` |
| Animatic | 5/12/12 秒，640×360，12 FPS，位于 `storyboard/animatics/` |
| 媒体门禁 | 每次导出先重拍当前关键帧与 Animatic，未批准即失败 |
| 非核心删除 | 全屏、全局键盘运输、固定 60 帧/2 秒成片配方 |

## 关键命令与结果

| 命令 | 结果 |
|---|---|
| `corepack pnpm lint` | exit 0 |
| `corepack pnpm typecheck` | exit 0 |
| `corepack pnpm test` | exit 0，127/127 |
| `corepack pnpm test:e2e` | exit 0，27/27 |
| `corepack pnpm validate:model` | exit 0，Khronos 0/0/0 |
| `corepack pnpm storyboard:render` | exit 0，19 帧全部 1920×1080 |
| `corepack pnpm storyboard:animatic` | exit 0，3 个 Animatic 生成；Rheostat 60/60、Joule 144/144、DC motor 144/144 个不同帧 |
| `corepack pnpm storyboard:check` | exit 1，19 帧待审（预期阻断） |
| `corepack pnpm storyboard:animatic:check` | exit 1，3 个 Animatic 待审（预期阻断） |
| 独立重拍的 SHA256 对比 | 关键帧 19/19 一致；Animatic 3/3 一致 |
| `storyboard:animatic:approve rheostat ...` | exit 1，关键帧未批准时拒绝 Animatic 批准（预期） |
| `corepack pnpm export:media` | exit 1，在编码前被关键帧门禁阻断（预期） |

## 待人工完成

审查入口：`storyboard/REVIEW.md`。

1. 查看 `storyboard/contact-sheets/{rheostat,joule,dc-motor}.svg`。
2. 逐帧批准或驳回 19 个关键帧。
3. 查看 `storyboard/animatics/*.mp4`，逐场景批准或驳回动态预览。
4. 全部批准后运行 `pnpm export:media`，生成新的定版媒体与哈希。

人工批准是设计质量边界，不能用自动测试或 AI 自批准替代。

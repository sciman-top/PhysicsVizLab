# T10 — 关键帧、Contact Sheet、Animatic 与媒体门禁
**前置**：T09。

## 任务
- 每次检查都从当前构建重拍关键帧，防止旧 PNG 为修改后的源资产背书。
- 生成三场景 Contact Sheet。
- 生成 12 FPS、640×360、与教学时长一致的 Animatic。
- 关键帧和 Animatic 分别使用 SHA256 批准记录；`export:media` 重新渲染当前版本并验证两步门禁。

## 验收
- `storyboard:check` 在未批准时 exit 1。
- `storyboard:animatic:check` 在未批准时 exit 1。
- 任一画面、资产、布局或镜头变化后旧批准自动失效。
- `export:media` 在门禁失败时不覆盖正式媒体。

## 状态
- STATUS: VERIFIED（工具链已完成基线，门禁持续维护）
- 证据: `tools/storyboard/render-keyframes.mjs`、`animatic.mjs`、`approve*.mjs`、`tools/media/export-all.mjs`。

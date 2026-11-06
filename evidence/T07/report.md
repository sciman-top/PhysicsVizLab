# T07 deterministic media export

日期：2026-11-07（Asia/Shanghai）

## 生成命令

```powershell
corepack pnpm export:media
```

## 输出

- `deliverables/electricity/rheostat/rheostat-timeline.{mp4,gif}`
- `deliverables/electricity/joule/joule-timeline.{mp4,gif}`
- `deliverables/electricity/dc-motor/dc-motor-timeline.{mp4,gif}`
- `.tools/media/<scene>/frames/frame_0000.png` … `frame_0059.png`（每场景 60 帧，中间产物不纳入 Git）
- `evidence/T07/media-export.json`
- `evidence/T07/frame-hashes.json`

## 验证

| 场景 | 分辨率 | 帧率 | 帧数 | 时长 | 编码 | 重拍一致 |
|---|---|---:|---:|---:|---|---|
| rheostat | 1920×1080 | 30 FPS | 60 | 2.0 s | H.264 / yuv420p | true |
| joule | 1920×1080 | 30 FPS | 60 | 2.0 s | H.264 / yuv420p | true |
| dc-motor | 1920×1080 | 30 FPS | 60 | 2.0 s | H.264 / yuv420p | true |

每场景的 MP4、GIF 与 60 帧集合 SHA256 见 [media-export.json](media-export.json)。ffprobe 结果由导出脚本直接记录。

## 边界

- 这是离线逐帧渲染，不是 MediaRecorder 实时录制。
- 当前版本无音轨、字幕与水印层；这些是可选制作层，不得改变物理状态。
- FFmpeg 只存在于制作链，不进入课堂播放器。

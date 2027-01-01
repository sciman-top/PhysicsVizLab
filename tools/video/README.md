# tools/video — 教学插图与交互 HTML 动画程序化讲解视频旁路管线（ADR-067 / ADR-089）

本目录是严格遵循 **ADR-057 / ADR-067 / ADR-089** 的独立旁路工具链，包含两条零侵入主交付的讲解视频生产线：
- **静态教学插图线（`render-video.mjs`，ADR-067）**：只读消费 `assets/diagrams/<slug>/diagram.json` 与 4K/2K 精修成品图；
- **交互 HTML 动画线（`render-lesson-video.mjs` + `merge-chapters.mjs`，ADR-089）**：只读驱动 `deliverables/PhysicsVizLab合集/<专题>/<中文名>.html` 离线单课的 `SceneDirector`，制作流程与教学访谈/口播铁律见 `.agents/skills/lesson-video-production/SKILL.md`。

## 技术路线（V3：通用程序化教学引擎 · 真人化配音 · 轻量物理状态联动 · 一源两用）
- **配音与可插拔 TTS 后端**：
  - 推荐高表现力 `gemini` 后端：设置 `GEMINI_API_KEY`（隔离在用户环境变量）后传入 `--backend gemini`，使用官方 `google-genai` SDK 调用 `gemini-3.8-flash-tts` + `Leda` 女声（英文防串词指令 + 局部拼音提示），配合 `read_file` 逐段耳听验收；
  - 零成本备选 `edge` 后端：`zh-CN-XiaoxiaoNeural`（4 GB 显存本机零压力，免 API Key）；
  - 教师真人录音：任意镜头设置 `audioOverride` 即可零改动替换音轨；
  - 统一物理术语发音词典：[pronunciation.json](pronunciation.json)（仅作用于 TTS 输入，不修改画面与字幕文字）。
- **视觉与轻量物理过程引擎**（`player.html` V4）：支持 `cover` 极简封面、`diagram` 4K 图纸舞台（柔和聚光 `spotlight`、`wirePaths` 支持交流柔和脉动 `pulse` 与慢动作双向往复 `ac`、`stateEvents` 支持高保真局部器材状态贴片 `imagePatch`——由 `generate-state-patches.py` 从 4K 底图程序化派生并自动内嵌进离线 HTML、`principleOverlay` 声明式 2D 物理过程原理动画如 `rcboPrinciple` 四阶段漏保演示、`annotations` 统一字幕安全区与顶部栏自动避让、`==关键词==`/`!!关键词!!` 逐条显现卡片）、`question` 结尾思辨卡（支持 `revealRatio` 先提问留白、再随配音揭示答案，结尾默认保留 2～3 秒定格）。
- **高质量编码与 BT.709 / EBU R128 质检**：`@playwright/test` + 本机 `ffmpeg`（`image2pipe` + `BT.601 Full → BT.709 TV` 真实色彩矩阵转换 + 原子单镜头哈希缓存 + 终混 `loudnorm` `-16 LUFS` + 默认 `H.264 High Profile Level 4.1 / CRF 18 / medium / yuv420p bt709 / AAC 192k 48 kHz / faststart`）；配套 `check-audio.py` 自动校验综合响度 LUFS、真峰值 dBTP、中段异常静音、音视频时长一致性与 `bt709(tv)` 色彩合规性。
- **一源两用（方案 A 单主版本）**：同一份 `storyboard-3min.json` 同时产出 ≤3 分钟课堂精讲 MP4 与零 CDN 单文件离线交互 HTML（支持 `--embed-audio` 内嵌同步配音、暂停/重播与全景/特写切换）。

## 快速命令（以 `household-wiring-2` 为例）

### 1. 首次安装独立 Python 环境
```powershell
# 基础环境（Edge/Gemini TTS + 质检）
uv sync --project tools/video

# 可选：加装轻量 CPU INT8 强制对齐（faster-whisper，零 PyTorch，用于 Gemini TTS / 真人录音的毫秒级 atCue 声波对齐）
uv sync --project tools/video --extra align
```

### 2. 合成配音、精准字幕与时间轴（带哈希缓存）
```powershell
uv run --project tools/video python tools/video/tts-and-timing.py `
  --storyboard assets/diagrams/household-wiring-2/storyboard.json
```

### 3. 渲染试点或完整成片（支持 1080p / 4K 与局部重渲）
```powershell
# 1080p 完整成片（4 Worker 并行，已缓存镜头自动跳过）
node tools/video/render-video.mjs `
  --timeline _external/video-cache/household-wiring-2/timeline.json `
  --out deliverables/教学插图/家庭配电线路示意图2/家庭配电线路示意图2_教学讲解_1080p.mp4 `
  --width 1920 --height 1080 --concurrency 4

# 仅渲染指定试点镜头
node tools/video/render-video.mjs `
  --timeline _external/video-cache/household-wiring-2/timeline.json `
  --out _external/video-cache/household-wiring-2/pilot.mp4 `
  --only-shots s01_overview,s02_meter

# 按需输出 4K 版本（3840x2160）
node tools/video/render-video.mjs `
  --timeline _external/video-cache/household-wiring-2/timeline.json `
  --out deliverables/教学插图/家庭配电线路示意图2/家庭配电线路示意图2_教学讲解_4K.mp4 `
  --width 3840 --height 2160 --concurrency 2
```

### 4. 生成单文件离线交互步进讲解 HTML（含同步配音）
```powershell
uv run --project tools/video python tools/video/build-interactive-walkthrough.py `
  --timeline _external/video-cache/household-wiring-2-3min/timeline.json `
  --image assets/diagrams/household-wiring-2/家庭配电线路示意图2_精修定稿_4K.webp `
  --out deliverables/教学插图/家庭配电线路示意图2/家庭配电线路示意图2_课堂精讲_分步讲解.html `
  --embed-audio
```

### 5. 音视频质检与全镜头关键帧验收拼图
```powershell
uv run --project tools/video python tools/video/check-audio.py `
  deliverables/教学插图/家庭配电线路示意图2/家庭配电线路示意图2_课堂精讲_1080p.mp4
uv run --project tools/video python tools/video/make-contact-sheet.py `
  --keyframes-dir _external/video-cache/household-wiring-2-3min/keyframes_1920x1080 `
  --out _external/video-cache/household-wiring-2-3min/contact_sheet.png
```

## 局部修改与增量重渲工作流
1. 修改 `assets/diagrams/<slug>/storyboard.json` 中任意镜头（例如调整 `s06_wet_sockets` 的旁白或 `callout` 卡片，或配置 `audioOverride` 换成真人录音）；
2. 重跑第 2 步 `tts-and-timing.py`（未改动的 8 个镜头直接命中配音缓存）；
3. 重跑第 3 步 `render-video.mjs`（未改动的 8 个镜头直接 `[CACHE HIT]`，仅重渲变动的 1 个镜头并秒级无损拼接）。

---

## 交互 HTML 动画教学视频管线（`render-lesson-video.mjs`）

面向 `deliverables/PhysicsVizLab合集/<专题>/<中文名>.html` 离线单课的程序化讲解视频流水线（专属技能规范见 `.agents/skills/lesson-video-production/SKILL.md`，分镜 Schema 见 `tools/video/lesson-storyboard.schema.json`）：

- **HTML 哈希自动联动**：`tts-and-timing.py` 自动计算 `lessonHtml` 的 SHA-256 并写入每个镜头的 `shotHash`（可用 `--ignore-html-hash` 覆盖）；修改 `src/` 并重编离线 HTML 后无需手改 `timeline.json`，自动触发增量重渲。
- **语义 Cue 锚点（`atCue`）**：`events`、`onceEvents`、`tracks` 与 `cameraTrack` 关键帧支持直接写 `"atCue": "台词关键词"`（可选 `"cueEdge": "start"|"end"` 与 `"cueOffsetSec"`），由 `tts-and-timing.py` 自动反算精确帧位，改台词或换语速时动作不漂移。
- **洁净舞台（`?stageOnly=1`）与稳态预演**：`minimalHud`/`stageOnly` 默认注入 `?stageOnly=1`；`--snapshots-only` 自动推进 `--settle-frames`（默认 36 帧）并调用 `SceneDirector.stepClock`，确保阻尼/插值收敛后再截图预演。
- **并行渲染、Windows 锁重试与自动质检**：支持 `--concurrency <N>` 多镜头并行渲染、原子重命名防 `EPERM` 重试，以及拼接完成后自动运行 `check-audio.py`（可用 `--no-qa` 跳过）。

```powershell
# 1. 若改动了课件源码，先重编单课离线 HTML
node tools/media/build-offline-html.mjs --scene convex-lens

# 2. 生成/增量更新配音、字幕与时间轴（含 lessonHtmlHash 与 atCue 解析）
uv run --project tools/video python tools/video/tts-and-timing.py `
  --storyboard scenes/optics/convex-lens/video-ch1-storyboard.json

# 3. 稳态关键帧预演（先目检位置再出片）
node tools/video/render-lesson-video.mjs `
  --timeline _external/video-cache/convex-lens-ch1-v3/timeline.json `
  --out deliverables/教学视频/凸透镜成像/凸透镜成像_第1章_光具座规律与遮挡真相_1080p.mp4 `
  --only-shots s04_blindzone_partial_to_full --snapshots-only

# 4. 增量渲染、EBU R128 终混并自动运行 check-audio.py
node tools/video/render-lesson-video.mjs `
  --timeline _external/video-cache/convex-lens-ch1-v3/timeline.json `
  --out deliverables/教学视频/凸透镜成像/凸透镜成像_第1章_光具座规律与遮挡真相_1080p.mp4 `
  --concurrency 2

# 5. 多章合集无损合并（保留原分段 + 写入章节跳转标记 + 自动音画质检）
node tools/video/merge-chapters.mjs `
  --out deliverables/教学视频/凸透镜成像/凸透镜成像_完整合集_1080p.mp4 `
  --title "凸透镜成像（完整合集）" `
  deliverables/教学视频/凸透镜成像/凸透镜成像_第1章_光具座规律与遮挡真相_1080p.mp4 `
  deliverables/教学视频/凸透镜成像/凸透镜成像_第2章_眼睛与眼镜_1080p.mp4 `
  deliverables/教学视频/凸透镜成像/凸透镜成像_第3章_人眼看凸透镜二次成像_1080p.mp4 `
  deliverables/教学视频/凸透镜成像/凸透镜成像_第4章_体成像畸变与眼球薄饼_1080p.mp4
```

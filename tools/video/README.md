# tools/video — 教学插图程序化讲解视频旁路管线（ADR-067）

本目录是严格遵循 **ADR-057 / ADR-067** 的独立旁路工具链：只读消费 `assets/diagrams/<slug>/diagram.json` 与 4K/2K 精修成品图，不侵入 `src/` 交互课件主线与 `deliverables/PhysicsVizLab合集/`。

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
uv sync --project tools/video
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

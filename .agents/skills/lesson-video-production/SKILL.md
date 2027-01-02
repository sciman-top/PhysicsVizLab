---
name: lesson-video-production
description: >-
  Use when planning, scripting, recording, re-shooting, or upgrading an
  instructional explainer video from a standalone PhysicsVizLab HTML lesson
  (HTML 动画教学讲解视频：教学思路访谈、口播脚本、Cue 语义分镜、增量渲染与音画质检).
  Not for building the interactive lesson itself or static 2D diagram videos.
---

# PhysicsVizLab HTML 动画教学视频制作工作流

本技能固化“**教学思路先行 + 单轨 HTML 同源直驱 + 语义 Cue 对齐 + 增量渲染与双轨质检**”的制作规范，服务于 `tools/video/render-lesson-video.mjs` 与 `scenes/<topic>/<slug>/video-*.json`。

---

## Step 0｜制作前教学思路访谈（强制前置门禁）

在编写任何分镜 JSON 或合成配音前，**必须先与教师（用户）沟通**，彻底弄明白你在真实课堂中是怎样使用这个动画的，**严禁按常规教材套路自行脑补流程**。

每次新视频立项，先做 **5 分钟前置体检**（确认目标场景具备 `SceneDirector`、`data-video-chrome="hide"`/`?stageOnly=1`、3D 自动 `setCameraPose`/`getCameraPose` 与必要时的 `stepClock`），再用 3～4 个问题对齐（如用户已提前说明某项则跳过）：
1. **课堂真实操作路径与关键快照**：你在课上是怎么一步步操作这个动画的？先给学生看什么、哪里停顿抛冲突、按什么顺序切视角或调参数？（可在浏览器中按 **`Ctrl+Shift+K`** 一键复制含 `urlQuery + state + camera` 的 JSON 快照给 AI，直接锚定精确机位与参数，消除盲猜返工。）
2. **本集唯一主线与舍弃清单**：本集要打透的 1～2 个核心重点/易错点是什么？哪些面板、次要规律或扩展玩法**坚决只字不提**？
3. **标志性口诀与比喻**：有没有你课上惯用的比喻、口诀或特定物理口径？
4. **配音与规格确认**：使用 `gemini` TTS（默认 `Leda`）、`edge` TTS 还是教师真人录音 `audioOverride`？目标分辨率（默认 `1920x1080` @ 30fps）？

> **确认门禁**：访谈后先给出一份极简《教学节拍与画面对照表》（每镜头 1 行：核心目的 / 关键画面 / 精炼口播，**建议单镜头控制在 15～25 秒 / 60～110 字甜点区**），待教师确认后再写分镜与配音。局部重拍或用户明确仅修某镜头时，直接进入 Step 2/3，无需重复访谈。

---

## Step 1｜口播语言与信息密度铁律

1. **风格标准**：语言精炼、简明扼要、重点突出、深入浅出、抑扬顿挫；**专业术语科学严谨**（遵循 `docs/03_物理教学科学性规范.md` 与 GB/T 3100–3102），**平常用语幽默风趣**，不靠冗长铺垫拉长时长。
2. **主次零妥协**：全部时长留给核心物理规律与关键演示，**其他次要方面只字不提**——不念界面按钮名、不介绍无关控件、不写套话开场白与空洞总结。
3. **去“AI 味”与听觉/字幕分离**：
   - **精简 `stylePrompt` 与内联停顿标签**：Gemini TTS 支持分镜级短语 `stylePrompt`（建议 ≤160 字符，勿写 `Read ONLY the exact transcript.`）与尖括号标签 `<short pause>`/`<long pause>`/`<laugh>`（勿连续堆叠；`tts-and-timing.py` 自动从字幕与 `atCue` 中剥离，并在 `--backend edge` 免费调试时自动转为标点及回退 Edge 音色）。
   - **短句口语化**：每口气控制在 8～16 字，少用“因此/然而/随之”等僵硬书面连接词与“敲黑板/吃了闭门羹”等网感套话；核心反直觉结论后在 `padEndSec` 留 `0.6～0.9s` 消化停顿（普通衔接 `0.25～0.35s`）。`--dry-run` 会自动报告 Anti-Slop 与节奏软告警。
   - **双轨分离与字幕重点标黄**：多音字、英文符号或物理量读法统一写入 `tools/video/pronunciation.json`（或 `spokenNarration`），保持屏幕字幕科学严谨；**每个镜头的核心物理结论/关键词必须用 `==高亮词==` 标黄**，单句字幕严控 18～22 字以内。

---

## Step 2｜语义 Cue 驱动分镜（`lesson-storyboard.schema.json`）

分镜文件位于 `scenes/<topic>/<slug>/video-<chapter>-storyboard.json`，遵循 `tools/video/lesson-storyboard.schema.json`：

1. **优先使用 `atCue` 语义锚点 + 分段缓动/平滑运镜替代盲猜 `atRatio`**：
   - 在 `events`、`onceEvents`、`tracks`、`cameraTrack` 或 `spotlights`/`annotations` 中，直接写 `"atCue": "压到正中间"`（覆层用 `startCue`/`endCue`，可附加 `"cueOffsetSec": -0.10` 给予视觉提前量；重复短语用 `"cueOccurrence": 2` 消歧），由 `tts-and-timing.py` 优先按 `faster-whisper` 逐字声波时间戳（±40ms 精度，含长句截断无 prompt 自动重试）反算精确 `at` / `atRatio`。
   - 轨道关键帧支持 `"easing": "easeInOut" | "linear" | "easeOut" | "easeIn" | "hold" | "smooth"`，循环周期参数（如 `modeB2DPointT`）可配置 `"wrapTracks": ["modeB2DPointT"]` 实现确定性匀速循环与定点暂停；`cameraInterpolation` 支持 `"orbit"`（绕物最短弧球面旋转）、`"spline"`（Catmull-Rom 连续运镜防中途刹停）与 `"linear"`。
   - 改台词、换语速或换教师真人录音时，画面动作与高亮覆层自动跟着声音走，不漂移；旧分镜的纯数值 `at` / `atRatio` 保持 100% 向后兼容。
2. **跨场景洁净舞台契约（`data-video-chrome` + `minimalHud` / `stageOnly`）**：
   - 全仓统一以 `data-video-chrome="hide"` 标记外框控制栏与弹窗、`data-video-pip="keep"` 标记教学画中画，不再依赖单课中文文本猜测。
   - 纯舞台演示默认 `"minimalHud": true, "stageOnly": true`（自动注入 `?stageOnly=1`）；若必须展示舞台内嵌**画中画对比小窗**（如“视网膜像 vs 大脑视觉像”），设 `"minimalHud": false, "stageOnly": true`。
   - 字幕模式支持 `"subtitleMode": "dom" | "ass" | "none"`（也可由 `--subtitle-mode` 覆盖）：默认 `dom`；设为 `ass` 时 3D 渲染层输出无字幕洁净缓存（`cleanShotHash`），终混由 FFmpeg `libass` 烧录样式字幕——**改字幕错别字或高亮词无需重渲 3D，3 秒重混出片**。
3. **节奏分层、三景别把控与重点高亮克制纪律**：
   - **三景别决策矩阵**：
     - **全景（Establishing）**：建立“物—镜—像”空间因果与连续演变，有效主体水平跨度占画面宽度 **65%～82%**（避免拉太远浪费像素与清晰度）；
     - **中景斜视（3/4 Relation）**：需同时看清 3D 体积、遮挡层次与正面成像时，取 25°～55° 侧角 + 15°～35° 俯角，优先用浏览器 `Ctrl+Shift+K` 实采锚定；
     - **特写（Close-up Proof）**：证明反直觉细节或微观结构时，**先全景交代位置，再平滑推进特写**（关键局部占画面 35%～60%）。
   - **单变量运动与节奏分层**：同一拍内尽量只变动一个主变量（要么调物理参数、要么转视角）；**2D / 抽象几何演变**速度宁慢勿快，在**反直觉临界点/特解点**显式停顿；**3D 宏观移动**避免无意义折返与中途刹停。
   - **保持画面纯粹 + 语义锚点 0 像素误差高亮**：不堆砌遮挡舞台的多余文字卡片；讲解反直觉局部（缺口、错位、光斑、小窗对照等）时，用半透明聚光灯（`dimOpacity` 控在 `0.35～0.42`，保留空间参照系）与极简指向标注（**每镜 ≤1～2 处、标注文字 ≤10 字、讲完即淡出**，配色避开原有红/蓝光路，优先亮琥珀黄 `#fde047` / 亮青 `#38bdf8`）。
   - **严禁在 3D/动态课件里手猜屏幕 `[x, y]` / `rect` 坐标**（相机旋转、缩放、物距变化必致错位）：必须优先在 `spotlights`/`annotations` 中声明语义 `"target"`（如 `"screen"`、`"screen-image"`、`"occluder-top-edge"`、`"modeb-2d-p"`、`"eye-compare-pip"`），由课件通过 `sceneDirector.registerAnchorProvider`（3D 复用 `src/render/threeAnchorProjection.ts` 的 `projectObjectBounds`/`projectWorldPoint`，2D 用画布内部映射，DOM 标 `data-video-anchor="..."`）在每帧 `rAF` 渲染完成后实时投影，保证 **0 帧延迟、0 像素误差**；场景本身已有标牌时不叠放重复文字标签。
4. **源码改动、并发会话防漂移与离线录制 4 大隐形陷阱自检**：
   - **离线录制 4 大源码级陷阱（必检）**：
     1. **`QualityGovernor` 自动降级**：逐帧截图帧间隔 > 24ms 易触发 `auto` 降级至 `safe`（`810p` + 关阴影），且 `balanced` 的 `maxPixelHeight: 1080` 会掐死超采样；录制前须确认场景未降级且超采样生效。
     2. **快速推参交互降采样**：高频推参（帧间隔 < 110ms）可能触发着色器降采样（如光屏 64 taps 模糊再突清的 two-step pop）。
     3. **导轨/平滑阻尼器二次滤波**：参数经内部弹簧阻尼（如 `railMotion`）会造成动作滞后旁白 0.15～0.35s 与终点溜车，录制态应直达目标坐标。
     4. **墙钟动画与整句估算漂移**：避免依赖 `performance.now()` 推进核心动画；Gemini TTS / 真人录音须启用 `faster-whisper` 声波强制对齐并核查逐字级 `atCue` 精度，不可静默退回字符估算。
   - 凡修改了 `src/`（含其他并发会话升级了物理模型、锁定参数或重命名 setter），先核对 `SceneDirector` 接口并**必须先重编离线 HTML**：
     ```powershell
     node tools/media/build-offline-html.mjs --scene <slug>
     ```
   - `tts-and-timing.py` 会自动把 `lessonHtml` 的 SHA-256 纳入每个镜头的 `shotHash`，HTML 一更新即自动失效旧镜头缓存且继续命中未改台词的 TTS 缓存，无需手改 `timeline.json`。

---

## Step 3｜静态预检、图文审片、增量渲染与双轨验收

### 1. 0 成本静态预检（调 TTS 前必跑）
```powershell
uv run --project tools/video python tools/video/tts-and-timing.py `
  --storyboard scenes/<topic>/<slug>/video-ch1-storyboard.json --dry-run
```
- 不发任何网络请求、不写盘，即时拦截拼写错误键名、无效 `easing`、缺失或重名 `atCue` 与超长镜头告警。

### 2. 生成配音与时间轴（带哈希缓存 + `atCue` 解析 + `.srt`/`.ass` + 可选声波强制对齐）
```powershell
uv run --project tools/video python tools/video/tts-and-timing.py `
  --storyboard scenes/<topic>/<slug>/video-ch1-storyboard.json
```
- 仅修改画面参数或重编 HTML、未改台词时，所有镜头自动命中 TTS 缓存（零 API 消耗）；同步产出 `<slug>.srt` 与带 `==高亮==` 样式的 `<slug>.ass`（`split_display_clauses` 自动保护 `==...==` 高亮词不被劈断，并将 `——` 纳入自然断句点）。
- **Gemini TTS 协议与防泄漏门禁**：`gemini-3.8-flash-tts` 将 `Part.text` 严格视为逐字念稿，`tts_providers.py` 必须通过原生 `Part(text=..., speech_metadata=SpeechMetadata(style=...))` 传递风格指令（绝不可拼在 `text` 正文前，否则会被直接念出英文）。
- **中文拼音模糊对齐与 fail-closed 音质门禁**：`uv sync --project tools/video --extra align` 启用 `faster-whisper`（CPU INT8）+ `pypinyin` 简繁/平翘舌/前后鼻音模糊拼音对齐（缓存 `.aligned.<model>.v2.json`），强制字符与字幕时间严格单调递增（严禁负时长与 `<0.45s` 闪现），并自动拦截英文指令泄漏、开头偏移（`>1.8s`）、尾部幻觉（`tail_gap > 2.5s`）与异常慢语速（`<2.8 字/秒`，自动重试 1 次，仍失败则阻断）。

### 3. 稳态关键帧预演与带网格审片总览图（先目检再出片，杜绝盲渲与盲猜坐标）
```powershell
node tools/video/render-lesson-video.mjs `
  --timeline _external/video-cache/<slug>/timeline.json `
  --out deliverables/教学视频/<专题>/<成片名>_1080p.mp4 `
  --only-shots <shot_id> --snapshots-only --grid
```
- `--snapshots-only` 自动推进帧数收敛至稳态并同步采样每个 `spotlight`/`annotation` 中点，搭配 `--grid` 在审片图上叠加 0.1 步长归一化坐标网格（成片不带网格），用 `read_file` 一眼即可精准读出高亮坐标并核对无穿模、无残留 UI。

### 4. 增量渲染与终混（1.5x 超采样 + 暗场高清编码 + `?videoRender=1` + 自动音画质检）
```powershell
node tools/video/render-lesson-video.mjs `
  --timeline _external/video-cache/<slug>/timeline.json `
  --out deliverables/教学视频/<专题>/<成片名>_1080p.mp4 `
  --concurrency 3
```
- 未改动镜头自动 `[CACHE HIT]`；自动注入 `?videoRender=1`（锁 `high` 档、放行超采样、禁用快速推参降采样与导轨阻尼、固定 `dtSec=1/60`）；默认采用经实测验证的 **`1.5x` 超采样 JPEG 98 + Lanczos 下采样 + `libx264 -preset slow -crf 18 -x264-params aq-mode=3:deblock=-1,-1:psy-rd=1.0,0.0`**（画质/速度/体积黄金平衡，可用 `--supersample` / `--frame-format` 覆写），并内置静帧复用（活跃高亮覆层自动跳过防卡死）、`--force-color-profile=srgb`、Windows 文件锁重试与 `check-audio.py` 自动质检：
  - 综合响度 `I ∈ [-20, -13]` LUFS（目标 `-16 LUFS`）、真峰值 `≤ -1.0 dBTP`；
  - 色彩空间 `bt709 / tv / yuv420p`；
  - 音画时长差 `≤ 0.25s`、中段无异常静音。

### 5. 成片抽帧目检（`VERIFIED` 必经门禁）
- 从最终 MP4（或变动镜头片段）抽取关键时刻画面并用 `read_file` 亲眼核对：
  1. 画面内容与对应字幕/口播完全同步；
  2. 几何边界、盲区、像距与读数无穿模、无遮挡、无残留 UI 控件；
  3. 确认无误后方可给出 `VERIFIED` 结论并汇报交付路径与文件大小。

### 6. 多章合集无损合并（保留原分段 + 自动写章节跳转标记 + 质检）
- 同一课件拍完多章后，使用可复用脚本一键无损合并为完整合集（保留所有原分段 MP4，写入播放器章节进度条标记，并自动跑 `check-audio.py`）：
```powershell
node tools/video/merge-chapters.mjs `
  --out deliverables/教学视频/<专题>/<课件名>_完整合集_1080p.mp4 `
  --title "<课件名>（完整合集）" `
  deliverables/教学视频/<专题>/<课件名>_第1章_*.mp4 `
  deliverables/教学视频/<专题>/<课件名>_第2章_*.mp4 ...
```

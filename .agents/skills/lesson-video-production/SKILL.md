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

1. **风格标准**：语言精炼、简明扼要、重点突出、深入浅出；**专业术语科学严谨**（遵循 `docs/03_物理教学科学性规范.md` 与 GB/T 3100–3102），**平常用语幽默风趣**。
2. **主次零妥协**：全部时长留给核心物理规律与关键演示，**其他次要方面只字不提**——不念界面按钮名、不介绍无关控件、不写套话开场白与空洞总结。
3. **听觉与字幕分离**：多音字、英文符号或物理量读法统一写入 `tools/video/pronunciation.json`（只作用于 TTS 输入，不篡改屏幕字幕的科学写法）。

---

## Step 2｜语义 Cue 驱动分镜（`lesson-storyboard.schema.json`）

分镜文件位于 `scenes/<topic>/<slug>/video-<chapter>-storyboard.json`，遵循 `tools/video/lesson-storyboard.schema.json`：

1. **优先使用 `atCue` 语义锚点 + 分段缓动替代盲猜 `atRatio`**：
   - 在 `events`、`onceEvents`、`tracks` 或 `cameraTrack` 关键帧中，直接写 `"atCue": "压到正中间"`（可附加 `"cueOffsetSec": -0.08` 给予 50～100 ms 视觉提前量；若同一短语在口播中出现多次，用 `"cueOccurrence": 2` 消歧），由 `tts-and-timing.py` 自动匹配台词时间戳反算精确 `at` / `atRatio`。
   - 轨道关键帧支持可选 `"easing": "easeInOut" | "linear" | "easeOut" | "easeIn" | "hold"`：2D 匀速扫描用 `"linear"`，瞬时复位/切换参数用 `"hold"`（无需 `±0.05s` 硬跳技巧）。
   - 改台词、换语速或换教师真人录音时，画面动作自动跟着声音走，不漂移；旧分镜的纯数值 `at` / `atRatio` 保持 100% 向后兼容。
2. **跨场景洁净舞台契约（`data-video-chrome` + `minimalHud` / `stageOnly`）**：
   - 全仓统一以 `data-video-chrome="hide"` 标记外框控制栏与弹窗、`data-video-pip="keep"` 标记教学画中画，不再依赖单课中文文本猜测。
   - 纯舞台演示默认 `"minimalHud": true, "stageOnly": true`（自动注入 `?stageOnly=1`）；若必须展示舞台内嵌**画中画对比小窗**（如“视网膜像 vs 大脑视觉像”），设 `"minimalHud": false, "stageOnly": true`。
   - 字幕模式支持 `"subtitleMode": "dom" | "ass" | "none"`（也可由 `--subtitle-mode` 覆盖）：默认 `dom`；设为 `ass` 时 3D 渲染层输出无字幕洁净缓存（`cleanShotHash`），终混由 FFmpeg `libass` 烧录样式字幕——**改字幕错别字或高亮词无需重渲 3D，3 秒重混出片**。
3. **节奏分层与关键停顿**：
   - **2D / 抽象几何演变**速度宁慢勿快，并在**反直觉临界点/特解点**（如 $2F$ 附近正圆、抛物线、单点探针暂停）显式停顿，让观众看清因果；
   - **3D 宏观移动**可适当提速但须走完完整过程；演示空间翻转/对照（如六面全颠倒）时，先给**物与像同框对比视角**，再推局部特写。
4. **源码改动与并发会话防漂移**：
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
- 仅修改画面参数或重编 HTML、未改台词时，所有镜头自动命中 TTS 缓存（零 API 消耗）；同步产出 `<slug>.srt` 与带 `==高亮==` 样式的 `<slug>.ass`。
- 若已安装可选轻量组 `uv sync --project tools/video --extra align`（零 PyTorch `faster-whisper` CPU INT8），对 `gemini` TTS 与真人录音（`audioOverride`）会自动做中文声波强制对齐并缓存 `.aligned.<model>.json`（可用 `--align-model tiny|base|small|none` 切换或关闭），未安装时自动静默回退到字符权重估算。

### 3. 稳态关键帧预演与自动审片总览图（先目检再出片，杜绝盲渲）
```powershell
node tools/video/render-lesson-video.mjs `
  --timeline _external/video-cache/<slug>/timeline.json `
  --out deliverables/教学视频/<专题>/<成片名>_1080p.mp4 `
  --only-shots <shot_id> --snapshots-only
```
- `--snapshots-only` 会自动推进足够帧数使物理阻尼/相机插值收敛到稳态后截图，并自动调用 `make-contact-sheet.py` 生成带 `shotId / 时间 / atCue / 台词` 压印的 `contact_sheet.png`；用 `read_file` 一眼目检总览图（必要时看单张原图）确认挡板/光屏/光路/视角精准无穿模。

### 4. 增量渲染与终混（默认静帧复用 + sRGB 色彩锁 + 并行 + 自动音画质检）
```powershell
node tools/video/render-lesson-video.mjs `
  --timeline _external/video-cache/<slug>/timeline.json `
  --out deliverables/教学视频/<专题>/<成片名>_1080p.mp4 `
  --concurrency 2
```
- 未改动镜头自动 `[CACHE HIT]`；内置静帧 Buffer 复用提速（讲解停顿帧跳过重复截图，可用 `--no-static-reuse` 关闭）、`--force-color-profile=srgb`、可选 `--encoder auto`（自动探测 NVENC/QSV 并回退 `libx264`）与 `--subtitle-mode dom|ass|none`；单镜头与终混均带 Windows 文件锁重试；拼接完成后自动调用 `tools/video/check-audio.py` 校验：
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

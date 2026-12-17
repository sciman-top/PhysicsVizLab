# Diagram Retouch Tooling, Environments & Pitfall Catalog

Load this reference before running any retouch step. Command forms live in `tools/diagrams/README.md`; this file records the constraints that broke work before.

## Locked Python environments (since 2026-12-14)

- All Python steps run in **two uv projects**, both pinned to Python 3.11 via `.python-version`:
  - `tools/diagrams/` — numpy, Pillow, OpenCV, rembg, onnxruntime (cutout, texture work, publishing, audits).
  - `tools/diagrams/iopaint-env/` — IOPaint 1.2.2 + CPU torch for LaMa erasure.
- Recreate with `uv sync --frozen --project tools/diagrams` (and `... --project tools/diagrams/iopaint-env`). `lama-erase.py` invokes IOPaint through `uv run --project tools/diagrams/iopaint-env --frozen` automatically; set `PVL_IOPAINT_BIN` to force a specific executable.
- **Why overrides exist in iopaint-env**: upstream `Sanster/IOPaint` is archived (last push 2025-04-29). A metadata-faithful resolve lands on transformers 5.x + huggingface-hub 2.x + Pillow 9.5.0, which break IOPaint (`cached_download` / `ResolvedRevision`); the checked-in `override-dependencies` reproduce the proven working set (measured byte-identical LaMa output vs the previous global install on 2026-12-14). IOPaint cannot share one strictly-resolved environment with rembg (`pillow>=13` vs its declared `Pillow==9.5.0`).
- Migration trigger: if `uv sync --frozen` ever fails to install IOPaint, migrate `lama-erase.py` to call LaMa directly (`advimman/lama`, Apache-2.0) instead of upgrading the archived application.

## External tools (outside the repos)

| Tool | Note |
|---|---|
| Upscayl 2.15.0 (`C:\Program Files\Upscayl\resources\bin\upscayl-bin.exe`) | Vulkan GPU upscale; models dir is hard-coded in `enhance-texture.py` |
| Inkscape 1.4.4 (`C:\Program Files\Inkscape\bin\inkscape.com`) | Prefer `inkscape.com` over `inkscape.exe` in PowerShell for synchronous exit codes and visible stderr/stdout |
| pngquant | On PATH via the Python Scripts dir; Unicode-safe staging handled by `publish-diagram.py` |
| Tesseract 5.5.0 | OCR audits; Chinese labels need `chi_sim.traineddata` in `.tools/tessdata/` (download from tesseract-ocr/tessdata_fast, Apache-2.0; `$PVL_TESSDATA_DIR` overrides the location) |
| ImageMagick 7.1.2 (`magick`) | Change-region diff audits |

## Windows + Python pitfalls

- **Unicode path I/O**: `cv2.imread`/`cv2.imwrite`, `upscayl-bin.exe`, and `pngquant` silently fail or fall back on Chinese filenames. Read/write raster images with `PIL.Image` (or `np.fromfile`/`imencode`), and stage CLI inputs/outputs through an ASCII `tempfile.TemporaryDirectory` (handled in `enhance-texture.py` and `publish-diagram.py`).
- **Glowing hardware extraction & subpixel re-alignment**: never segment glowing white bulbs/lamps against light walls via brightness thresholding (it bites chunks out of the white dome). Verify any `(dx, dy)` offset against the unedited source via `cv2.matchTemplate` on crisp details (e.g. screw threads), then extract via `GrabCut` with outer-wall background borders and a core-axis foreground seed.

## 3-Layer non-destructive architecture (root cure for multi-round edits)

For new or heavily revised diagrams, build a **true 3-layer source of truth** from the start instead of repeatedly patching a flattened AI bitmap:

- `Layer 0` (`base_clean.png`): 100% object-free clean background plate (wall, floor, empty box, continuous DIN rails — zero wires, zero fixtures).
- `Layer 1` (`fg_*.png`): independent transparent RGBA hardware/appliance cutouts — extract via `tools/diagrams/cutout.py` (rembg + `birefnet-general-lite`, or 3D layered render). **NEVER** use rectangular background crops or stretched small wall tiles, which destroy warm lighting gradients and clip fixture edges like lamp shades.
- `Layer 2` (SVG `<text>`, wires & `#layer-fg-cords`): 100% unified vector wires, labels, parameters, symbols and re-routed power cords on top of `base_clean.png` — eliminates "new vs. old wire" mismatches entirely. **NEVER** alpha-matte raster text from a shadowed wall, and **NEVER** use luminance thresholding (`lum < 110`) behind flattened raster cords.
- **No raster wire stubs in `fg_*.png`**: erase old raster wire stubs cleanly at hardware/canopy boundaries, and extend SVG vector wires a few pixels behind `#layer-fg-hardware` so there is zero color mismatch or alignment seam.
- **Tight-silhouette hardware vs rectangular crops**: never move or clone switches/lamps on lit walls using rectangular bounding boxes or `diff`-only masks — they carry the old wall's illumination gradient and create visible rectangular color blocks. Segment the exact geometric/contour silhouette and synthesize a fresh soft drop shadow on `base_clean.png`.

## Erasure, cloning & wire rules

- **Material-aware local erasure** — match the erasure primitive to the surface's lighting geometry:
  - *Lit plaster wall streaks*: compact 1:1 native-res `LaMa` ROI (< 600 px) strictly padded clear of adjacent wires/bezels/text.
  - *Vertically-brushed metal / cylindrical shells* (range hood chimney, fridge door, cabinet AC): copy the exact same-column gradient vertically from an adjacent clean band with 3–4 px edge feathering.
  - *Horizontally-curved shells* (wall AC lower bezel, washer top strip): fill with row-wise median sampled from a guaranteed-blank same-height strip (never wide-copy horizontally across nearby LED digits).
  - *Longitudinally-lit brass busbars* (removing an extra screw): linearly interpolate left-to-right between clean columns on both sides + subtle metal grain (`sigma ≈ 1.1`).
  - *Flat plastic nameplates, LCD panels & headers* (CHNT blue bars, breaker faceplates, meter LCD/casing): **avoid solid single-color rectangles** (visible flat patch under studio lighting) and **avoid LaMa near blue handles or tight text fringes** (hallucinates phantom handles/glyphs). Fit a **centered 2D linear illumination plane** `(x - mx, y - my)` via least-squares with outlier rejection (fall back to median when only 1 sample strip exists; never clamp slope without centering coordinates first, or the intercept drifts by `x * slope`). When an erased label sits 1–2 px from a vertical 3D bezel groove, restore the groove band via column-median copy from the clean groove directly above/below instead of widening the flat-plane box across it.
- **Closed-loop text ink-bbox calibration (root cure for text drift)**: SVG `<text y="...">` is the font baseline, not the ink center `cy`, so open-loop hand-typed coordinates systematically drift 4–12 px across fonts/scripts. Also, measuring source text with a naive `gray < thresh` box without masking adjacent dark wires/bezels (e.g. a blue wire beside a vertical Chinese title) pulls `cx` off by 10+ px. Always isolate source ink strictly clear of adjacent wires/bezels, render the SVG with Inkscape, run `tools/diagrams/verify-retouch.py` to compare `Orig vs Final` ink bounding boxes `(cx, cy, w, h)` and protected-structure `max_pixel_diff == 0.0`, feed `(-dCx, -dCy)` back into the SVG, and re-verify 400% zoom crops.
- **Non-destructive switch/rocker 3D enhancement**: never replace or outline photorealistic white rocker switches with 4-sided dark-bordered SVG rectangles (creates a flat sticker look). Keep 100% of the original rocker pixels and add only a subtle vertical tilt gradient (`opacity <= 0.10–0.20`) plus a soft downward cast shadow (`<linearGradient>`) flush strictly below the measured inner rocker bottom edge.
- **No mid-span hard wire splices (zero seam rule)**: never terminate a newly drawn SVG wire with a `butt` endcap mid-span on an existing raster wire (even 0.5 px offset, shifted specular highlight, or 5% hue delta creates a glaring step + shadow stub). Always (a) run modified wires **continuously** to the next physical terminator, or (b) if a straight segment must merge onto an untouched raster wire, measure the raster wire's exact RGB cross-section and apply a 24–30 px SVG `<mask>` + `<linearGradient>` alpha-feather transition.
- **Never crush wire luminance during filmic/depth grading**: on bright walls, thin red/blue wires have low Rec.709 luminance (`L ≈ 0.18`); large-radius local contrast or dark S-curves crush raster red wires to dark maroon. Isolate wire masks from grading; lock all raster + SVG wires to one unified GB/T 6995 target palette (L `#DC1E18`, N `#007AE6`, PE `#FCE61E` + `#2FA818`).
- **Yellow-green PE wire in SVG**: solid yellow base (`stroke="#E6C200"`) overlaid with dashed green (`stroke="#18A028" stroke-dasharray="9,9" stroke-linecap="butt"`).
- **Foreground occlusion**: extract plugs/cords as transparent RGBA PNG (`fg_plugs.png`) placed in `#layer-fg-plugs` above `#layer-wires-*` so recessed wires run cleanly behind plugs.
- **Flush bezel termination**: `cv2.polylines` leaves rounded endcaps that poke into socket/switch bezels. Extend wires past the bezel edge, then restore the original top bezel pixels on top so wires terminate flush behind the hardware.
- **Subpixel alignment & T-junction dots**: measure busbar/wire centroids before routing branches. Draw all T-junction nodes uniformly (`r ≈ 1.5 × wire_width`, e.g. `r=6` for 4 px wires) with subtle shadow + highlight so T-connections clearly distinguish from non-connecting crossovers.
- **Geometric hardware & busbar layering**: repair strictly-horizontal industrial structures (DIN rails, box rims) by parallel structural bridging or vector redraw rather than pixel diffusion; verify no rail end-gap is cloned into the middle of a continuous rail. Mount long brass PE busbars **on the box backplane UNDER crossing L/N branch wires**, with solid cap-free metal ends connecting naturally to incoming PE and enclosure ground.
- **Twin hardware / plug tail cloning**: clone blank panel strips strictly from **un-branded, shadow-free** regions (avoid brand logos and adjacent plug shadows); extract intact multi-part plug strain-relief tails as a separate RGBA top layer (`fg_*_plug_tail.png`) placed **above** SVG `#layer-fg-cords` so the cord emerges seamlessly from the tail center. Always verify with a 5× side-by-side zoom crop before publishing.
- **3D relief / outside-only shadows & symmetric reconstruction**: when synthesizing supersampled drop shadows/bevels for white switches or sockets, strictly mask out the faceplate interior (`mask_outside`) so blurred outer shadows never tint the white faceplate grey. To repair notched symmetric hardware (e.g. round ceramic lamp bases), mirror the intact opposite half (preserving authentic studio shading) instead of pasting a flat solid disc. Move multi-part appliances (range hood + chimney) as one piece — never split and re-splice chimney and body.
- **Socket 16A conversion**: remove upper 2-pin slots strictly above the plug head (`y` bounded above plug top), and add a 4× supersampled rocker switch (`16A` + red LED indicator) in the upper bezel.
- **Strict inset erasure & chamfer/bezel protection**: never let a faceplate erasure box cross onto outer breaker bevels, DIN-rail gaps, or socket inner relief grooves (keep at least 2–3 px inset and verify `max_pixel_diff == 0` outside the target text zone). Never use large-kernel `MORPH_CLOSE` masks to clean text inside rounded or 45°-chamfered brand bars (it squares off corners and bleeds onto white housings); fill strictly inside an inset text rectangle and redraw crisp vector brand text (`CHNT 正泰` / `CHNT`) in SVG.
- **Post-upscale defect & glyph audit**: `Upscayl high-fidelity-4x → 1× Lanczos` + `micro-detail` removes AI noise and boosts 3D realism, but it also sharpens previously faint **vertical wall smudges**, **isolated bright specks**, and **malformed small CJK glyphs** (e.g. `正泰` on AI-generated blue bars) into glaring artifacts. Always inspect full-res tiles after upscaling, clean exposed wall streaks via 2D plane interpolation, and replace every small raster brand bar with SVG vector text. `enhance-texture.py micro-detail` now enables HSV wire protection + Sobel flat-wall protection by default.

## Inkscape 1.4.4 CLI

- Do **NOT** use SVG2 `<feDropShadow>` inside `<g>` layers — Inkscape 1.4.4 emits `WARNING: unknown type: svg:feDropShadow` and skips rendering the filtered group. Use dual `<path>` layers (`transform="translate(1.5,2)" opacity="0.22"` shadow + base + `-0.4,-0.7` specular highlight) instead.

## 生图调用与来源登记纪律

- **代码原生优先、生成兜底**（吸收 `openai/skills` 的 `skills/.system/imagegen/SKILL.md` 做法；该仓库经 GitHub API 未检出许可证，只吸收做法、不复制文本）：项目内已有可编辑原生格式的源文件、或需要确定性代码原生输出（本仓如 SVG 矢量层、Canvas 绘制）时，不使用生成图；仅当明确需要照片/插画/精灵图等位图素材且原生手段无法产出时才用生成，并照常登记 `source.json`。
- **外部/付费生成调用流程**（借鉴 `AgriciDaniel/banana-claude`，MIT，2026-12-14 核实）：每次付费调用前先给出计划并取得明确批准；单次尝试，“Never silently auto-retry.”——失败即如实记录失败原因，不静默换参数或换出口重试。
- **本机环境事实与技能正文分离**（借鉴 `SlavaSexton/ComfyUI-Agent-Kit`，Apache-2.0，2026-12-14 核实）：`machine.md` 式本机安装记录 “written once and never overwritten”，一次写成、后续只增不改；动手前先读其 `KNOWN_ISSUES.md` 式已知问题清单。本仓对应实践即上文“Locked Python environments”一节：环境事实带日期固化在锁定清单里。
- **元数据与标识**：清除、重编码等处理环节会丢失文件元数据，隐式标识不能只依赖单一文件字段。《人工智能生成合成内容标识办法》要点：第五条＝服务提供者在生成合成内容的文件元数据中添加隐式标识；第十条＝用户使用网络信息内容传播服务发布生成合成内容应主动声明并使用平台标识功能，任何组织和个人不得恶意删除、篡改、伪造、隐匿标识。技术参照 [C2PA 规范](https://spec.c2pa.org/specifications/specifications/2.1/specs/C2PA_Specification.html)（2026-12-14 核对可达；`contentauth/c2patool` 为 Apache-2.0）。对外发布如何处理由发布者评估，本仓登记不构成法律意见。

## 5. 数据驱动、真 4K 渲染与教师纯净交付（2026-12-14 实测沉淀）

- **Windows 下 Inkscape 必须调用 `inkscape.com`（同步 CLI 封装）**：`C:\Program Files\Inkscape\bin\inkscape.exe` 为 GUI 入口，从 PowerShell 调用会立即异步脱离返回 0 导致后续脚本读不到导出 PNG；同步 CLI 导出必须使用 `C:\Program Files\Inkscape\bin\inkscape.com`。
- **真 4K（3840×2160）超清双轨导出优于二次全局锐化**：对已做过 4× SSAA + 微质感的 2K 底板叠加第二轮全局锐化易产生黑边与噪点；正确升质路径是用 `enhance-texture.py upscale --model high-fidelity-4x --target-scale 1.5` 生成 4K 底板，再用 `inkscape.com --export-width=3840 --export-height=2160` 令 SVG 中全部小字与国标符号按 2.25× 像素密度真矢量重绘（6–8 px 极小铭牌清晰度质变，且零幻觉风险）。
- **`pngquant` 极限视觉无损实测阈值**：含平滑墙面渐变与金属铜排的写实教学图在 `--quality=90-98` 会触发 exit 99（256 色无法满足下限 90）；实测 **`--quality=75-98 --speed=1 --strip`** 可稳定缩减 ~72% 体积（2K `5.4→1.49 MB`、4K `11.2→3.05 MB`），SSIM 保持 `0.978–0.984`，200% 近邻放大无色带。
- **离线 HTML 的 `file://` 无污染导出**：在 `file://` 协议下直接 `<img src="foo.png">` 绘制到 `<canvas>` 会触发浏览器 Tainted Canvas 安全拦截；将高质量 WebP/PNG 以 `data:image/...;base64` 内嵌进单文件 HTML，既实现零外网依赖秒开，又确保一键导出 PNG/WebP 在 `file://` 下稳定可用。
- **工程资产目录与教师纯净交付目录严格分离**：`assets/diagrams/<slug>/` 保存母版（`base_clean.png`、`.svg`、`diagram.json`、`source.json`、质检报告）且 2K/4K 成品均显式标明 `_2K` / `_4K`；面向教师的纯净成品经 `publish-diagram.py --deliver-dir` 收口至 `deliverables/教学插图/<中文名>/`（只放无损/轻量 PNG、WebP 与离线 HTML）。
- **结构化真源与对象白名单闭环**：`diagram.json`（`schemas/diagram.schema.json`）+ `sync-diagram.py --check` + `verify-retouch.py --diagram --allow-ids` 构成可机检的局部修改闭环，禁止为单张写实插图盲目引入全图拆层或重型 AIGC 平台。

## 6. 程序化教学讲解视频旁路管线（ADR-067，2026-12-14 实测沉淀）

- **零重框架确定性渲染（HTML/SVG + Playwright + FFmpeg `image2pipe`）**：无需引入商业许可的 Remotion 或已停更的 Motion Canvas；在 `tools/video/player.html?render=1` 暴露纯函数 `window.setShotFrame(idx, frame)`，由仓内 `@playwright/test` 逐帧截屏直喂 `ffmpeg -f image2pipe -vcodec mjpeg`（`q=96`）编码为 `libx264 crf=18`，不落盘数千张临时 PNG。
- **无头 Chromium 性能红线：禁止 `backdrop-filter: blur()`**：实测无头软件光栅化下 `backdrop-filter` 会把单帧渲染拖慢至 ~300 ms（~3 fps）；改用深色半透明渐变面板 + 内高光边框并配合 `mjpeg q=96` 管道与多 Worker 并行，单 Worker 提速至 ~14.5 fps，9 镜头 2 分 43 秒 1080p 视频总耗时 <3 分钟。
- **原子写入 + 镜头级哈希缓存 + 音频无缝拼接**：单镜头必须先编码至 `.tmp.mp4` 成功后 `renameSync` 为 `<shotId>_<hash>.mp4`，避免中途中断污染缓存；最终 `ffmpeg -f concat` 采用 `-c:v copy -c:a aac -b:a 192k`（视频流 100% 无损直拷、音频单次无缝重编码），彻底消除 AAC 拼接 `Non-monotonous DTS` 警告（9 镜头全缓存重拼仅需 ~5 秒）。
- **Audio-First 与一源两用**：先由 `tools/video/tts-and-timing.py`（`edge-tts` 免 Key + `ffprobe` 精测时长，或 `audioOverride` 导入教师真人录音）定稿 `timeline.json` 与 `.srt`，再同步产出 MP4 视频与零外网依赖单文件离线步进讲解 HTML（`build-interactive-walkthrough.py`）。
- **Gemini 3.8 Flash / Flash-Lite TTS 实测防误读与防串词红线（2026-12-15 实测）**：使用官方 `google-genai` SDK（`v1beta`）生成中文讲解时：① **禁止在 `contents` 前置大段中文风格提示词**（易把提示词一起念出），必须改用**英文简短 style directive + 冒号 + 中文正文**；② **必须加逐字防串词约束**（`Strictly read ONLY the exact transcript word for word without adding any extra words or trailing sentences`），否则自由播客风格下偶尔会即兴续写过渡句；③ **交付前必须实听全片音频**，发现个别多音字/口误（如 `过载 zǎi`、`闭合回路`、`左中右相`）时，仅在单镜头上通过 `shot.stylePrompt` + 拼音标注局部重录，保留其余镜头哈希缓存零重渲。API Key 仅从进程环境变量或 Windows `HKCU\Environment` 读取，严禁入库或打印。
- **课堂视频双版本、声学门禁与学科严谨性红线（2026-12-15 实测）**：
  - 采用两份分镜 JSON 分流**课堂精讲版（≤ 3 分钟，靠文案精简与稳重固定镜位，1080p 仅 ~18 MB）**与**完整科普版（~4 分钟）**，严禁机械加速牺牲真人感；
  - 交付前执行 `tools/video/check-audio.py` 自动检查响度、削波峰值（> -0.5 dB 告警）与片中异常长静音，并坚持人工/实听复核；
  - **通用能力 vs 专题资产分层（方案 A 终极收口）**：
    - 跨课题通用能力（`tools/video/`）：`player.html` 支持 `pulse` 柔和交流脉动与 `ac` 慢动作双向往复（禁止单向直流 `flow` 误示交流电）、`stateEvents` 声明式物理状态联动（`breakerOff` / `switchOff` / `dimRect` + `activeRange`）、思考题延迟揭示（`cardData.revealRatio`，提问期不剧透答案）、`build-interactive-walkthrough.py --embed-audio` 单文件离线内嵌同步配音（零 CDN，支持课堂播放/暂停/全景特写切换）、`render-video.mjs` 默认 `H.264 High Profile Level 4.1 + CRF 18 + medium + faststart`、`check-audio.py` EBU R128（LUFS / True Peak dBTP）与音视频时长对齐校验。
    - 家庭电路专题资产（`assets/diagrams/household-wiring-2/`）：唯一正式主版本收口为 `storyboard-3min.json`（≤3 分钟课堂精讲终极版），早期 4 分钟版归档至 `_external/versions/diagrams/household-wiring-2/archived-4min-20261215/` 明确标记历史非正式版，杜绝双轨科学性漂移。
  - **家庭电路 7 项严谨科学底线**：① 统一规范术语相线（L）、中性线（N）、保护线（PE），中性线正常对地**接近 0 V**但不能认为一定不带电；② 区分有电压与有电流，接通形成完整闭合回路才有交流工作电流，不得用单向直流表现交流电；③ 并联等压、各支路独立工作，接入并正常工作的负载增多时干路电流通常增大，不无条件将 `I=P/U` 推广至所有实际交流负载；④ 漏电保护器采用“当剩余电流达到规定的动作条件时迅速切断电路”，不将 30 mA / 0.1 s 或蓝色复位键推广为所有型号绝对规律，跳闸后先排故再按对应型号要求恢复供电；⑤ 保护线正常不承载工作电流，绝缘故障时提供保护通路并助保护装置动作，三孔插座“左中右相，上接保护线”，适用于需要保护接地的用电器（不将金属外壳或潮湿环境一刀切）；⑥ 相线先接开关，断开墙壁开关后开关前相线仍可能带电，更换灯具或检修前必须切断对应支路电源并确认无电；⑦ 双线触电未产生足够剩余电流时漏保可能不动作，保护装置不能替代“不接触低压带电体，不靠近高压带电体”。

## 7. 真实摄影图细线与弱对比度结构清晰化（2026-12-17 实测沉淀）

- **真实摄影图禁手工加粗描边**：在实拍蓝天/云朵与铁塔照片上叠加不透明加粗矢量描边会立即破坏光学真实感（呈生硬“假白条”观感）；实拍照片细线（如塔顶避雷线、分裂输电导线）必须坚持**零加粗、零手绘假线**的纯像素级细节显影，仅对示意图/铭牌文字使用 SVG 矢量重建。
- **真实照片超分模型选型（`remacri-4x` 优于 `high-fidelity-4x`）**：实测高压输电塔 4×→2× Lanczos SSAA 对比，`high-fidelity-4x` 易残留原图灰雾感与蓝天 JPEG 细白点噪点；`remacri-4x` 在压实暗部钢架黑位、洗净天空颗粒与保持细线连贯度上均显著更优。若上游已有高质量通透超分底板，应直接基于该原尺寸底板做局部细线显影，避免二次降质。
- **1D 方向性脊线显影 + 暗色硬边侵蚀保护**：对 1 px 级弱对比度细线，整图锐化会放大天空颗粒并在暗色硬边（如铁塔桁架）产生白晕；正确做法是在 LAB 亮度通道沿导线切线方向做 1D 高斯平滑去噪（`L_along`）、减除垂直向平滑背景（`L_bg`）得到纯脊线信号（`ridge = L_along - L_bg`），仅在导线窄带掩膜内按需回加，并用侵蚀后的高亮背景掩膜（如 `gray > 105` + `erode`）严格避开暗色硬边，可在 200% 放大下实现零天空颗粒、零桁架白晕的自然清晰化。
- **核查聊天预览图尺寸，防误用压缩缩略图**：聊天窗口上传的图片预览会被自动缩小（如 `2366×1578 → 1024×683`）；二次精修前务必先打印像素尺寸并优先定位本地原尺寸文件，禁止在缩略图上直接导出定稿。

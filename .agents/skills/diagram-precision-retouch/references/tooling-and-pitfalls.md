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

## Inkscape 1.4.4 CLI

- Do **NOT** use SVG2 `<feDropShadow>` inside `<g>` layers — Inkscape 1.4.4 emits `WARNING: unknown type: svg:feDropShadow` and skips rendering the filtered group. Use dual `<path>` layers (`transform="translate(1.5,2)" opacity="0.22"` shadow + base + `-0.4,-0.7` specular highlight) instead.

## 生图调用与来源登记纪律

- **代码原生优先、生成兜底**（吸收 `openai/skills` 的 `skills/.system/imagegen/SKILL.md` 做法；该仓库经 GitHub API 未检出许可证，只吸收做法、不复制文本）：项目内已有可编辑原生格式的源文件、或需要确定性代码原生输出（本仓如 SVG 矢量层、Canvas 绘制）时，不使用生成图；仅当明确需要照片/插画/精灵图等位图素材且原生手段无法产出时才用生成，并照常登记 `source.json`。
- **外部/付费生成调用流程**（借鉴 `AgriciDaniel/banana-claude`，MIT，2026-12-14 核实）：每次付费调用前先给出计划并取得明确批准；单次尝试，“Never silently auto-retry.”——失败即如实记录失败原因，不静默换参数或换出口重试。
- **本机环境事实与技能正文分离**（借鉴 `SlavaSexton/ComfyUI-Agent-Kit`，Apache-2.0，2026-12-14 核实）：`machine.md` 式本机安装记录 “written once and never overwritten”，一次写成、后续只增不改；动手前先读其 `KNOWN_ISSUES.md` 式已知问题清单。本仓对应实践即上文“Locked Python environments”一节：环境事实带日期固化在锁定清单里。
- **元数据与标识**：清除、重编码等处理环节会丢失文件元数据，隐式标识不能只依赖单一文件字段。《人工智能生成合成内容标识办法》要点：第五条＝服务提供者在生成合成内容的文件元数据中添加隐式标识；第十条＝用户使用网络信息内容传播服务发布生成合成内容应主动声明并使用平台标识功能，任何组织和个人不得恶意删除、篡改、伪造、隐匿标识。技术参照 [C2PA 规范](https://spec.c2pa.org/specifications/specifications/2.1/specs/C2PA_Specification.html)（2026-12-14 核对可达；`contentauth/c2patool` 为 Apache-2.0）。对外发布如何处理由发布者评估，本仓登记不构成法律意见。

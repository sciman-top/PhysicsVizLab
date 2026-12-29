# Diagram Retouch Tooling, Environments & Pitfall Catalog

Load before running retouch or diagram-video steps. Command forms live in `tools/diagrams/README.md` and `tools/video/README.md`.

## 1. Locked Python Environments & External Tools

- **Two uv projects** (pinned Python 3.11 via `.python-version`, recreate with `uv sync --frozen --project <dir>`):
  - `tools/diagrams/` — numpy, Pillow, OpenCV, rembg, onnxruntime (cutout, texture, publish, audits).
  - `tools/diagrams/iopaint-env/` — IOPaint 1.2.2 + CPU torch for LaMa erasure (`lama-erase.py` calls it via `uv run --frozen`; `PVL_IOPAINT_BIN` overrides). Upstream `Sanster/IOPaint` is archived, so `override-dependencies` pin the working set; if `uv sync --frozen` ever breaks, migrate `lama-erase.py` directly to `advimman/lama` (Apache-2.0).
- **External tools**: Upscayl 2.15.0 (`upscayl-bin.exe`), Inkscape 1.4.4 (**MUST use `inkscape.com`**, never `inkscape.exe`, so PowerShell gets synchronous exit codes), `pngquant`, Tesseract 5.5.0 (`chi_sim.traineddata` in `.tools/tessdata/`), ImageMagick 7.1.2 (`magick`).
- **Windows Unicode I/O**: `cv2.imread/imwrite`, `upscayl-bin.exe`, and `pngquant` fail on Chinese filenames — read/write via `PIL.Image` and stage CLI I/O through an ASCII `tempfile.TemporaryDirectory`.
- **Chat thumbnail trap**: chat UI downscales uploaded previews — always verify full pixel dimensions on disk before editing.

## 2. Three-Layer Architecture & Material-Aware Erasure

- **3-layer non-destructive source of truth**:
  - `Layer 0` (`base_clean.png`): clean background plate (zero wires/fixtures).
  - `Layer 1` (`fg_*.png`): transparent RGBA cutouts via `tools/diagrams/cutout.py` (`birefnet-general-lite`) or `GrabCut` (never rectangular wall crops or luminance thresholding on glowing white bulbs; verify offsets via `cv2.matchTemplate`). Erase old raster wire stubs at hardware boundaries.
  - `Layer 2` (SVG `<text>`, wires, `#layer-fg-cords`): unified vector wires/labels above `base_clean.png`.
- **Material-aware erasure**:
  - *Lit plaster wall*: compact 1:1 native-res `LaMa` ROI (`< 600 px`) clear of wires/bezels/text.
  - *Vertically-brushed metal / cylindrical shells*: vertical same-column gradient copy + 3–4 px feather.
  - *Horizontally-curved shells*: row-wise median from a blank same-height strip.
  - *Brass busbars*: horizontal linear interpolation + subtle metal grain (`sigma ≈ 1.1`).
  - *Flat plastic nameplates / LCDs*: **centered 2D least-squares illumination plane** `(x - mx, y - my)` with outlier rejection (avoid flat rectangles and LaMa near handles/text); keep `2–3 px` inset from bevels/grooves (`max_pixel_diff == 0` outside target zone) and restore vertical bezel grooves via column-median copy. Never use large-kernel `MORPH_CLOSE` inside rounded/chamfered brand bars.
- **Closed-loop text calibration**: SVG `<text y>` is baseline, not ink center. Isolate source ink clear of adjacent wires/bezels, render via `inkscape.com`, run `verify-retouch.py` to measure `(dCx, dCy)` and protected-structure `max_pixel_diff == 0.0`, feed `(-dCx, -dCy)` back, and verify 400% zoom crops.
- **Wire & hardware rules**:
  - Never mid-span hard-splice an SVG wire onto a raster wire with `butt` endcaps; run continuously to the terminator or use a 24–30 px `<mask>` + `<linearGradient>` feather matching raster RGB cross-section.
  - Isolate wire masks from filmic grading; lock all wires to GB/T 6995 (`L #DC1E18`, `N #007AE6`, `PE #FCE61E` + dashed `#18A028`).
  - Extend wires slightly past bezels then restore top bezel pixels; place foreground plugs (`fg_plugs.png` / `fg_*_plug_tail.png`) above `#layer-wires-*`; mount brass PE busbars on the backplane **under** crossing L/N wires; draw uniform T-junction dots (`r ≈ 1.5 × wire_width`).
  - Keep photorealistic rocker switch pixels intact (only subtle tilt gradient `opacity <= 0.20` + soft cast shadow below inner bottom edge); mask outside-only shadows (`mask_outside`) so white faceplates never tint grey; mirror intact opposite half for notched symmetric hardware.
  - **Inkscape 1.4.4 SVG2 caveat**: do NOT use `<feDropShadow>` (skipped with warning); use dual `<path>` shadow + specular highlight layers.

## 3. Upscaling, Real Photos, Compression & Delivery

- **Diagram 4K & compression**: prefer `enhance-texture.py upscale --model high-fidelity-4x --target-scale 1.5` + `inkscape.com --export-width=3840 --export-height=2160` (true vector text at 4K) over second-pass global sharpening. Inspect 100% tiles after upscaling for sharpened wall streaks/specks and malformed CJK glyphs. `pngquant` sweet spot for smooth walls is `--quality=75-98 --speed=1 --strip` (~72% smaller, SSIM `0.978–0.984`).
- **Real photographs (fine wires / low-contrast structures)**: never hand-draw thick opaque vector strokes over sky/steel photos; prefer `remacri-4x` over `high-fidelity-4x` to suppress sky noise and haze; enhance 1 px wires via 1D tangent-direction ridge extraction in LAB (`L_along - L_bg`) masked strictly inside bright sky (`gray > 105` + `erode`) to avoid dark-truss halos.
- **Provenance & separation**: code/vector-native first, AI generation only when bitmap photography/illustration is required; paid API calls require explicit plan + single-shot execution (never silently auto-retry); record origin in `source.json`. Keep `assets/diagrams/<slug>/` lean (source plate + `.svg` + `diagram.json` + `source.json` + single representative render), and mirror multi-size PNG/HTML teacher packs to `deliverables/教学插图/<中文名>/` (embed base64 images in offline HTML to avoid `file://` Tainted Canvas).

## 4. Programmatic Diagram Walkthrough Video Sidecar (ADR-067)

- **Zero-framework deterministic pipeline**: `tools/video/player.html?render=1` exposes `window.setShotFrame(idx, frame)` driven by Playwright → `ffmpeg -f image2pipe -vcodec mjpeg` (`q=96`) → `libx264 crf=18` (`High@4.1`, BT.709 `yuv420p`, `+faststart`). **Ban `backdrop-filter: blur()`** in headless Chromium (~300 ms/frame penalty).
- **Atomic shot cache & audio-first**: encode shots to `.tmp.mp4` then `renameSync` to `<shotId>_<hash>.mp4`; final concat uses `-c:v copy -c:a aac -b:a 192k` (avoids AAC `Non-monotonous DTS`). Run `tts-and-timing.py` first (`timeline.json` + `.srt`), then render MP4 and single-file `--embed-audio` walkthrough HTML from one `storyboard-3min.json`.
- **Gemini TTS guardrails**: use short **English** style directive + colon + Chinese transcript + verbatim anti-adlib constraint (`Strictly read ONLY the exact transcript word for word...`); never prepend long Chinese prompts (gets read aloud). Always audit final audio with `check-audio.py` (EBU R128 LUFS / True Peak / silence) and ear-check polyphones; re-record only the affected shot.
- **Household-wiring 7 scientific baselines**: (1) use standard terms L/N/PE (N is *near* 0 V, not guaranteed dead); (2) distinguish voltage vs closed-loop AC current (use `pulse`/`ac`, never one-way DC `flow`); (3) parallel branches share voltage and operate independently, avoid unconditional `I=P/U` for all AC loads; (4) state RCBO trips when residual current meets rated conditions (do not generalize 30 mA / 0.1 s / blue reset button to all models); (5) PE carries no normal load current and protects appliances requiring protective earthing ("左中右相，上接保护线"); (6) switch breaks L, upstream remains live—cut breaker and verify dead before maintenance; (7) RCBO may not trip on L-N two-wire shock—never replace safe electrical habits.

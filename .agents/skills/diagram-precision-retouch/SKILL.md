---
name: diagram-precision-retouch
description: Use this skill when repairing, rewiring, relabeling, or enhancing scientific/physics/engineering diagrams (e.g. household electrical wiring, circuit schematics, optical/mechanics illustrations) without breaking component topology or introducing pixel artifacts.
---

# Diagram Precision Retouch & Vector Reconstruction Workflow

## Core Principle: Single-Track Serial Pipeline
Do **NOT** maintain two parallel versions. Execute one clean serial track (details and failure catalogs live in the references — load them before the corresponding step):

1. **AI Super-Resolution (Optional)**: `uv run --project tools/diagrams python tools/diagrams/enhance-texture.py upscale --src <in.png> --dst <out.png> --model high-fidelity-4x` (or `remacri-4x`; avoid `ultrasharp-4x` on smooth walls/diagrams — gritty noise/halos — and prefer Lanczos downscale from 4× to target 2K/3K for supersampled AA). Small text/nameplates are ALWAYS rewritten in SVG after upscaling. Pitfalls: [tooling-and-pitfalls.md](./references/tooling-and-pitfalls.md).
2. **Clean Erase (Material-Aware + Protected-Structure Gate)**:
   - **HARD BAN**: `cv2.inpaint(TELEA)` or Laplace-diffusion solvers for large objects/shadows — diffusion bleeds dark bezels into gray clouds and leaves seams.
   - **Material routing**: use compact 1:1 native-res `IOPaint / LaMa` (< 600 px) for textured/isolated regions (`lama-erase.py --preview` pre-flight mandatory); use column-median copy for vertically-brushed metal or vertical 3D bezel grooves; use **centered 2D least-squares illumination plane fitting** (with outlier rejection) for studio-lit flat plastic/LCD panels where LaMa hallucinates nearby handles or text.
   - **Protected-structure integrity gate**: before rendering SVG, assert `max_pixel_diff == 0.0` between `orig` and `base_clean` on every adjacent kept structure (LCD digits, bezel lines, wires, hardware buttons). **NEVER** restore patches from older uncleaned plates.
   - Environment: IOPaint runs through the locked project `tools/diagrams/iopaint-env` (upstream archived; see [tooling-and-pitfalls.md](./references/tooling-and-pitfalls.md)).
3. **Vector Reconstruction (`SVG` + Inkscape CLI + Closed-Loop Alignment)**: draw ALL modified/added wires, junction dots, GB striped wires, foreground occluders and labels in a **portable `.svg`**, then export the final PNG via Inkscape. **Never eyeball SVG `<text x, y>` open-loop** — run `tools/diagrams/verify-retouch.py` to measure rendered ink bounding boxes vs source centroids and feed `(-dCx, -dCy)` back until `|dCx|, |dCy| <= 1.5 px`. Never splice raster wire strips. Layer-0/1/2 architecture, switch shading rules, and wire rules: [tooling-and-pitfalls.md](./references/tooling-and-pitfalls.md).
4. **Photorealistic Texture & Lighting Enhancement (structure-locked)**:
   - *Zero-hallucination fast path*: `micro-detail` (CLAHE + multi-scale high-pass) on the **background/hardware base only**, SVG layer untouched.
   - *Optional AI Img2Img / ControlNet path*: `tools/diagrams/comfyui_tile_controlnet_workflow.json` is an **UNVERIFIED template** — this machine has NO ComfyUI environment (measured 2026-12-14). Build and test an environment before relying on it; keep the `.svg` as the editable source of truth either way.
   - *Hybrid full-res AI polish + surgical SVG text audit*: after any full-resolution AI realism pass, audit **every tiny label at 100% zoom** (see the GB checklist reference for the hallucination-prone fields) and patch only the broken ones via SVG overlay. Isolate wire masks from filmic grading; lock all wires to one GB/T 6995 palette.
5. **Visually-Lossless Compression & Mandatory Delivery Contract**:
   - `assets/diagrams/<slug>/` tracks ONLY the latest final asset + portable `.svg` + referenced layer PNGs (never v1/v2 drafts) **plus the provenance sidecar `source.json`** (origin of the base image, processing steps, verification items, third-party marks; `tools/diagrams/diagram_source.py` maintains the machine-owned file inventory, `publish-diagram.py` refreshes it automatically).
   - `<中文名>_精修定稿.png` (exported from the `.svg` via Inkscape, optionally pngquant) + `<中文名>_矢量可编辑.svg` (relative `xlink:href` to layer PNGs) + supporting layers.
   - Archive superseded versions into `_external/versions/diagrams/<slug>/`:
     `uv run --project tools/diagrams python tools/diagrams/publish-diagram.py --slug <slug> --src <exported_png> --name <中文名_精修定稿.png> --svg <diagram.svg> --svg-name <中文名_矢量可编辑.svg> --layers <base_clean.png> ... --archive <intermediates...>`
   - Every publish also writes two **review aids** (not gates, not evidence) into `_external/diagrams-audit/<slug>/`: a change-region diff vs the previous version (ImageMagick) and an OCR text dump of the final PNG (Tesseract chi_sim+eng). The OCR dump is calibrated for small printed nameplates (recall 12/13 on the CHNT plate) but CANNOT read large stroked section titles (recall 2/11) — the human checklist below is never optional.

## Verified Tooling & Environments
- All Python steps run inside the two locked uv projects (`tools/diagrams/pyproject.toml`, `tools/diagrams/iopaint-env/pyproject.toml`); recreate with `uv sync --frozen --project <dir>`. Command forms and the external-tool inventory (Upscayl/Inkscape/pngquant/Tesseract/ImageMagick, incl. the chi_sim tessdata download): [tooling-and-pitfalls.md](./references/tooling-and-pitfalls.md) and `tools/diagrams/README.md`.

## Domain Checklists
- Household electrical diagrams (GB 50096 / JGJ 242 / 2024 PEP physics), breaker & RCBO allocation, socket polarity, meter nameplates, GB standard numbers: [gb-household-wiring-checklist.md](./references/gb-household-wiring-checklist.md)

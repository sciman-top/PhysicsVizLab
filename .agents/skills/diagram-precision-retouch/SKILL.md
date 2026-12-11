---
name: diagram-precision-retouch
description: Use this skill when repairing, rewiring, relabeling, or enhancing scientific/physics/engineering diagrams (e.g. household electrical wiring, circuit schematics, optical/mechanics illustrations) without breaking component topology or introducing pixel artifacts.
---

# Diagram Precision Retouch & Vector Reconstruction Workflow

## Core Principle: Single-Track Serial Pipeline
Do **NOT** maintain two parallel versions. Execute one clean serial track:
1. **AI Super-Resolution (Optional, for low-res hardware photos)**: Run `upscayl-bin.exe -n high-fidelity-4x -s 4` (Vulkan GPU) or `spandrel` before text erasing so metal screws and plastic textures stay crisp.
2. **Clean Erase (`OpenCV` + `IOPaint / LaMa`)**: Generate tight masks for wires, obsolete text, and artifacts while protecting colored non-wire elements (meters, breakers, flames, lamp glow). Run `iopaint run --model=lama --device=cpu` to seamlessly heal wall/wood/panel textures without rectangular color blocks.
3. **Vector Reconstruction (`SVG` + `Inkscape CLI`)**: Draw all lines, junction dots, national-standard striped wires (e.g. PE Yellow-Green), foreground occluders (`#layer-fg-plugs`), and clean `Noto Sans SC` labels in an editable `.svg`, then export via `Inkscape`.
4. **Optional Photorealistic Upscale (AI Img2Img / ControlNet)**: Only when product-grade lighting/metal/wood realism is required, pass the 100%-accurate rasterized diagram as a strict structural reference. Keep the `.svg` as the editable source of truth.
5. **Visually-Lossless Extreme Compression (`pngquant` + `pyoxipng`)**: For teaching slides/web delivery, run `pngquant --quality=84-96 --speed=1` followed by `oxipng.optimize(..., level=4, strip=StripChunks.safe())` to shrink PNGs by **65%–70%** with virtually imperceptible quality loss (or `oxipng` alone for 100% lossless).
6. **Repository Asset & Version Archival Convention (PhysicsVizLab)**:
   - Track **only the latest final asset** + portable `.svg` source inside `assets/diagrams/<slug>/` (never commit `v1`/`v2`/intermediate drafts into Git).
   - Archive all prior versions and intermediate exports into `_external/versions/diagrams/<slug>/` (gitignored), using:
     `python tools/diagrams/publish-diagram.py --slug <slug> --src <new_png> --name <final_name.png> --archive <intermediates...>`

## Verified Tooling & Pitfalls (Windows + Python 3.11)
- **IOPaint Dependency Pin**: `iopaint 1.2.2` requires `transformers==4.44.2`, `diffusers==0.27.2`, `huggingface-hub==0.25.2` (newer `transformers 5.x` / `huggingface-hub 2.x` break `cached_download` / `ResolvedRevision`).
- **Inkscape 1.4.4 CLI (`C:\Program Files\Inkscape\bin\inkscape.exe`)**:
  - Do **NOT** use SVG2 `<feDropShadow>` inside `<g>` layers — Inkscape 1.4.4 emits `WARNING: unknown type: svg:feDropShadow` and skips rendering the filtered group!
  - Use dual `<path>` layers (`transform="translate(1.5,2)" opacity="0.22"` shadow + base + `-0.4,-0.7` specular highlight) instead.
- **Yellow-Green PE Wire in SVG**: Solid yellow base (`stroke="#E6C200"`) overlaid with dashed green (`stroke="#18A028" stroke-dasharray="9,9" stroke-linecap="butt"`).
- **Foreground Occlusion**: Extract plugs/cords as transparent RGBA PNG (`fg_plugs.png`) and place in `#layer-fg-plugs` above `#layer-wires-*` so recessed wires run cleanly behind plugs.
- **Socket 16A Conversion**: Remove upper 2-pin slots strictly above the plug head (`y` bounded above plug top), and add a 4x supersampled rocker switch (`16A` + red LED indicator) in the upper bezel.
- **Seamless Local Patching (Zero Banding / Color Blocks)**: Never tile narrow strips across lit metallic/wall backplates (causes periodic vertical banding). Reconstruct lit backplates using vertical column mean + horizontal brightness slope + subtle grain. For wires crossing hardware (e.g., PE brass block), use a tight mask (covering only the 8–10px wire) with `LaMa`, then `cv2.seamlessClone(..., NORMAL_CLONE)` tightly around the hardware itself—never include high-contrast box bezels inside the Poisson ROI. Use Gaussian-blurred shadow masks + 1px edge feathering when cloning breakers.
- **Wire Color Matching & Continuous Strokes**: Never hardcode oversaturated RGB when patching rendered diagrams; sample the true BGR base and specular highlight directly from original wire cross-sections so new/old segments have zero color mismatch. Avoid mid-span seams by erasing back to a junction dot or bezel edge and drawing in one continuous stroke.
- **Flush Bezel Termination**: `cv2.polylines` leaves rounded endcaps that poke into socket/switch bezels. When extending wires to a socket/switch, copy full anti-aliased wire width (or draw) past the bezel edge, then restore the original top bezel pixels on top so wires terminate flush behind the hardware.
- **Subpixel Alignment & T-Junction Dots**: Measure busbar/wire centroids before routing branches. Draw all T-junction nodes uniformly (`r ≈ 1.5 × wire_width`, e.g., `r=6` for `4px` wires) with subtle shadow + highlight so T-connections clearly distinguish from non-connecting crossovers.

## Household Electrical Diagram Checklist (GB 50096 / JGJ 242 / 2024 PEP Physics)
- **Terminology & Colors**: `相线` (Red L), `中性线` (Blue N), `保护线` (Yellow-Green PE).
- **Main Sequence**: Incoming Mains → `电能表` (L-in, L-out, N-in, N-out; PE bypasses meter & main breaker directly to PE busbar) → `总断路器` (2P, top-in bottom-out, Left-L / Right-N) → Branch Breakers.
- **Breakers & RCBO Allocation**: Main breaker uses a **2P MCB (no 30mA RCBO)** to avoid nuisance tripping and total blackout. Branch RCBOs (`2P` or `1P+N`, load wired strictly to main L/N terminals, never the right blank assembly holes) protect all ordinary sockets and low-mounted **cabinet AC sockets**; high-mounted wall-split ACs ($\ge 1.8\,\text{m}$) and **lighting circuits** use plain MCBs. 2P breakers follow Left-L / Right-N; 1P+N/1P MCBs switch **only Phase (L)**.
- **3-Pin Sockets**: Facing front, **Left = Neutral (Blue), Top = PE (Yellow-Green), Right = Phase (Red)**. High-power loads (storage water heater, wall AC, cabinet AC) use **16A 3-pin-only switched sockets**.
- **Lighting Switches**: **Phase (L) enters and is switched; Neutral (N) bypasses switches directly to lamps** in parallel.

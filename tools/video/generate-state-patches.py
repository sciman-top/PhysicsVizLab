#!/usr/bin/env python3
"""
Procedural photorealistic apparatus state-patch generator for PhysicsVizLab diagrams.
Pure Pillow implementation (zero extra dependencies beyond tools/video venv).

Derives high-resolution local state patches (breaker OFF, rocker switch OFF, TV screen OFF,
LED bulb OFF) directly from the 4K master diagram so texture, perspective, lighting, and
sharpness match the base diagram seamlessly.

Each generated PNG patch is exported with its exact 2560x1440 logical canvas rect in
states/manifest.json for direct consumption by player.html (stateEvents type: "imagePatch").
"""

from __future__ import annotations

import argparse
import json
import math
import pathlib
from typing import Any

from PIL import Image, ImageDraw, ImageFilter


def to_4k_box(rect_2k: tuple[int, int, int, int], scale: float) -> tuple[int, int, int, int]:
    return tuple(int(round(v * scale)) for v in rect_2k)


def make_feathered_mask(w: int, h: int, radius: int, feather: int) -> Image.Image:
    mask = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(mask)
    inset = max(1, feather)
    draw.rounded_rectangle([inset, inset, w - 1 - inset, h - 1 - inset], radius=radius, fill=255)
    if feather > 0:
        mask = mask.filter(ImageFilter.GaussianBlur(radius=feather))
    return mask


def clamp_u8(v: float) -> int:
    if v < 0:
        return 0
    if v > 255:
        return 255
    return int(round(v))


def generate_breaker_off(img: Image.Image, scale: float, out_path: pathlib.Path) -> dict[str, Any]:
    """
    Generate realistic tripped/OFF handle state for CHNT NXBLE-63 (rcbo-3).
    Flips the blue 3D toggle handle assembly vertically from upper (ON) to lower (OFF)
    while preserving original plastic shading, adds realistic recessed green OFF indicator
    windows in the upper recess, and blends smoothly into the breaker housing.
    """
    rect_2k = (1628, 304, 1796, 424)
    x1, y1, x2, y2 = to_4k_box(rect_2k, scale)
    patch = img.crop((x1, y1, x2, y2)).convert("RGBA")
    w, h = patch.size

    mx1, my1, mx2, my2 = int(w * 0.045), int(h * 0.05), int(w * 0.955), int(h * 0.92)
    mech = patch.crop((mx1, my1, mx2, my2))
    mw, mh = mech.size

    # Vertically flip the 3D handle assembly so the raised blue lever moves to the bottom (OFF)
    mech_flipped = mech.transpose(Image.Transpose.FLIP_TOP_BOTTOM)

    # Smooth continuous top-down relighting (no abrupt horizontal seam)
    px = mech_flipped.load()
    for y in range(mh):
        t = y / max(1, mh - 1)
        # Smooth sinusoidal curve: gently recessed upper slot (~0.92), crisp lower lever (~1.02)
        f = 0.93 + 0.09 * math.sin(t * math.pi * 0.85)
        for x in range(mw):
            r, g, b, a = px[x, y]
            px[x, y] = (clamp_u8(r * f), clamp_u8(g * f), clamp_u8(b * f), a)

    result = patch.copy()
    inner_mask = make_feathered_mask(mw, mh, radius=int(6 * scale), feather=max(1, int(1.5 * scale)))
    result.paste(mech_flipped, (mx1, my1), inner_mask)

    # Authentic compact recessed green OFF status indicators inside the two upper pole drums
    ind_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(ind_layer)
    ind_y1 = int(h * 0.145)
    ind_y2 = int(h * 0.225)
    for lx_frac, rx_frac in [(0.175, 0.395), (0.605, 0.825)]:
        ix1, ix2 = int(w * lx_frac), int(w * rx_frac)
        draw.rounded_rectangle(
            [ix1 - 1, ind_y1 - 1, ix2 + 1, ind_y2 + 1],
            radius=int(2.5 * scale),
            fill=(16, 48, 30, 140),
        )
        draw.rounded_rectangle(
            [ix1, ind_y1, ix2, ind_y2],
            radius=int(2.0 * scale),
            fill=(34, 186, 94, 232),
        )
        draw.rounded_rectangle(
            [ix1 + 2, ind_y1 + 1, ix2 - 2, ind_y1 + max(2, int((ind_y2 - ind_y1) * 0.32))],
            radius=int(1.2 * scale),
            fill=(167, 243, 208, 120),
        )

    # Soft cast shadow strictly beneath the lowered blue handle
    shadow_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(shadow_layer)
    sdraw.rounded_rectangle(
        [int(w * 0.08), int(h * 0.87), int(w * 0.92), int(h * 0.93)],
        radius=int(3 * scale),
        fill=(10, 18, 35, 75),
    )
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=int(2.2 * scale)))

    result = Image.alpha_composite(result, ind_layer)
    result = Image.alpha_composite(result, shadow_layer)

    # Mask strictly to the inner handle mechanism so outer white housing stays 100% original
    outer_mask = Image.new("L", (w, h), 0)
    outer_mask.paste(inner_mask, (mx1, my1))
    result.putalpha(outer_mask)
    result.save(out_path)
    return {"id": "rcbo3_off", "file": out_path.name, "rect": list(rect_2k)}


def generate_tv_off(img: Image.Image, scale: float, out_path: pathlib.Path) -> dict[str, Any]:
    """
    Generate realistic powered-off TV screen for appliance-tv.
    Preserves the exact black bezel, silver logo, stand feet, and wooden wall/floor;
    replaces only the inner LCD panel with a matte charcoal-black screen and soft
    diagonal glass reflection.
    """
    rect_2k = (1222, 1184, 1472, 1330)
    x1, y1, x2, y2 = to_4k_box(rect_2k, scale)
    patch = img.crop((x1, y1, x2, y2)).convert("RGBA")
    w, h = patch.size

    # Exact inner LCD panel bounds tightly tucked right inside the black TV bezel
    sx1, sy1 = int(w * 0.019), int(h * 0.014)
    sx2, sy2 = int(w * 0.978), int(h * 0.954)
    sw, sh = sx2 - sx1, sy2 - sy1

    screen_img = Image.new("RGBA", (sw, sh), (0, 0, 0, 255))
    spx = screen_img.load()
    inv_sw = 1.0 / max(1, sw - 1)
    inv_sh = 1.0 / max(1, sh - 1)
    for y in range(sh):
        ny = y * inv_sh
        edge_y = min(ny, 1.0 - ny)
        for x in range(sw):
            nx = x * inv_sw
            edge_x = min(nx, 1.0 - nx)
            vig = min(1.0, max(0.58, min(edge_x, edge_y) / 0.055))
            diag = nx * 0.72 + ny * 0.55
            sheen = math.exp(-((diag - 0.42) ** 2) / 0.018) * 19.0 + math.exp(-((diag - 0.54) ** 2) / 0.005) * 9.0
            r = (16.0 + 10.0 * (1.0 - ny) + 5.0 * (1.0 - nx) + sheen) * vig
            g = (20.0 + 11.0 * (1.0 - ny) + 6.0 * (1.0 - nx) + sheen * 1.05) * vig
            b = (28.0 + 14.0 * (1.0 - ny) + 8.0 * (1.0 - nx) + sheen * 1.15) * vig
            spx[x, y] = (clamp_u8(r), clamp_u8(g), clamp_u8(b), 255)

    result = patch.copy()
    smask = make_feathered_mask(sw, sh, radius=int(2 * scale), feather=max(1, int(1.5 * scale)))
    result.paste(screen_img, (sx1, sy1), smask)

    alpha = Image.new("L", (w, h), 0)
    alpha.paste(smask, (sx1, sy1))
    result.putalpha(alpha)
    result.save(out_path)
    return {"id": "tv_off", "file": out_path.name, "rect": list(rect_2k)}


def generate_switch_off(img: Image.Image, scale: float, out_path: pathlib.Path) -> dict[str, Any]:
    """
    Generate realistic OFF rocker state for wall-switch-2.
    Vertically flips the 3D rocker key inside the faceplate so the top tilts outward
    and the bottom sits flush, and extinguishes the red indicator bar.
    """
    rect_2k = (2282, 888, 2374, 982)
    x1, y1, x2, y2 = to_4k_box(rect_2k, scale)
    patch = img.crop((x1, y1, x2, y2)).convert("RGBA")
    w, h = patch.size

    kx1, ky1 = int(w * 0.22), int(h * 0.14)
    kx2, ky2 = int(w * 0.79), int(h * 0.81)
    kw, kh = kx2 - kx1, ky2 - ky1

    rocker = patch.crop((kx1, ky1, kx2, ky2))
    # Cleanly erase the glowing red indicator slit & its anti-aliased pink halo using surrounding key tone
    rpx = rocker.load()
    ex1, ey1 = int(kw * 0.34), int(kh * 0.09)
    ex2, ey2 = int(kw * 0.66), int(kh * 0.24)
    for y in range(ey1, ey2):
        # Sample clean white plastic color from left/right of the slit on the same row
        lr, lg, lb, _ = rpx[max(0, ex1 - 3), y]
        rr, rg, rb, _ = rpx[min(kw - 1, ex2 + 3), y]
        for x in range(ex1, ex2):
            t = (x - ex1) / max(1, ex2 - ex1)
            r = clamp_u8(lr * (1 - t) + rr * t)
            g = clamp_u8(lg * (1 - t) + rg * t)
            b = clamp_u8(lb * (1 - t) + rb * t)
            rpx[x, y] = (r, g, b, rpx[x, y][3])

    # Flip rocker vertically so the raised 3D bevel/shadow moves from bottom to top (toggled OFF)
    rocker_off = rocker.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    fpx = rocker_off.load()
    for y in range(kh):
        f = 0.95 + 0.07 * (y / max(1, kh - 1))
        for x in range(kw):
            r, g, b, a = fpx[x, y]
            fpx[x, y] = (clamp_u8(r * f), clamp_u8(g * f), clamp_u8(b * f), a)

    # Draw subtle unlit dark-gray indicator slit back at its true upper position on the rocker
    rdraw = ImageDraw.Draw(rocker_off)
    rdraw.rounded_rectangle(
        [int(kw * 0.39), int(kh * 0.14), int(kw * 0.61), int(kh * 0.195)],
        radius=max(1, int(1.2 * scale)),
        fill=(146, 150, 156, 220),
    )

    result = patch.copy()
    kmask = make_feathered_mask(kw, kh, radius=int(3 * scale), feather=max(1, int(1.8 * scale)))
    result.paste(rocker_off, (kx1, ky1), kmask)

    s_layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    sdraw = ImageDraw.Draw(s_layer)
    sdraw.rectangle([kx1 + 2, ky1, kx2 - 2, ky1 + int(5 * scale)], fill=(25, 30, 38, 72))
    s_layer = s_layer.filter(ImageFilter.GaussianBlur(radius=int(2 * scale)))
    result = Image.alpha_composite(result, s_layer)

    alpha = Image.new("L", (w, h), 0)
    alpha.paste(kmask, (kx1, ky1))
    result.putalpha(alpha)
    result.save(out_path)
    return {"id": "switch2_off", "file": out_path.name, "rect": list(rect_2k)}


def generate_bulb_off(img: Image.Image, scale: float, out_path: pathlib.Path) -> dict[str, Any]:
    """
    Generate realistic powered-off LED bulb state for luminaire-led-bulb.
    Transforms the glowing pure-white frosted dome into an unlit cool-gray 3D shaded
    frosted globe and neutralizes the warm wall glow directly around the bulb.
    """
    rect_2k = (2382, 816, 2492, 976)
    x1, y1, x2, y2 = to_4k_box(rect_2k, scale)
    patch = img.crop((x1, y1, x2, y2)).convert("RGBA")
    w, h = patch.size

    cx, cy = w * 0.495, h * 0.305
    rx, ry = w * 0.325, h * 0.218
    neck_y = h * 0.468

    # Build tight crisp dome mask so cool-gray shading never bleeds onto the wall
    dome_mask = Image.new("L", (w, h), 0)
    src_px = patch.load()
    dm_px = dome_mask.load()

    for y in range(h):
        ny = (y - cy) / ry
        for x in range(w):
            nx = (x - cx) / rx
            dist = math.hypot(nx, ny)
            r, g, b, _ = src_px[x, y]
            if dist <= 0.99 and y <= neck_y and r > 228 and g > 224 and b > 210:
                dm_px[x, y] = 255

    dome_mask = dome_mask.filter(ImageFilter.GaussianBlur(radius=max(0.8, 0.9 * scale)))
    dm_px = dome_mask.load()

    result = patch.copy()
    out_px = result.load()
    for y in range(h):
        ny = (y - cy) / ry
        for x in range(w):
            nx = (x - cx) / rx
            dist = math.hypot(nx, ny)
            r, g, b, a = out_px[x, y]

            # 1. Gently neutralize warm wall light spill around the upper bulb area
            if dist > 0.98 and y < h * 0.52 and r > 205 and g > 195 and b > 175:
                spill = math.exp(-((dist - 1.12) ** 2) / 0.65)
                r = r * (1.0 - 0.11 * spill)
                g = g * (1.0 - 0.08 * spill)
                b = b * (1.0 - 0.03 * spill)

            # 2. Shade frosted polycarbonate dome into unlit 3D matte cool-gray globe
            dm = dm_px[x, y] / 255.0
            if dm > 0.004:
                nz_sq = max(0.0, 1.0 - nx * nx - ny * ny)
                nz = math.sqrt(nz_sq)
                ndotl = max(0.0, min(1.0, nx * (-0.38) + ny * (-0.48) + nz * 0.79))
                spec = (ndotl ** 6) * 26.0
                ur = 158.0 + 58.0 * ndotl + spec
                ug = 163.0 + 60.0 * ndotl + spec
                ub = 173.0 + 62.0 * ndotl + spec
                r = r * (1.0 - dm) + ur * dm
                g = g * (1.0 - dm) + ug * dm
                b = b * (1.0 - dm) + ub * dm

            out_px[x, y] = (clamp_u8(r), clamp_u8(g), clamp_u8(b), a)

    outer_mask = make_feathered_mask(w, h, radius=int(18 * scale), feather=max(5, int(10 * scale)))
    result.putalpha(outer_mask)
    result.save(out_path)
    return {"id": "bulb2_off", "file": out_path.name, "rect": list(rect_2k)}


def save_comparisons(img: Image.Image, scale: float, out_dir: pathlib.Path, patches: list[dict[str, Any]], compare_dir: pathlib.Path) -> None:
    compare_dir.mkdir(parents=True, exist_ok=True)
    for p in patches:
        x1, y1, x2, y2 = p["rect"]
        pad = 36
        cx1, cy1 = max(0, int((x1 - pad) * scale)), max(0, int((y1 - pad) * scale))
        cx2, cy2 = min(img.width, int((x2 + pad) * scale)), min(img.height, int((y2 + pad) * scale))
        before = img.crop((cx1, cy1, cx2, cy2))
        after_full = img.copy()
        patch_img = Image.open(out_dir / p["file"]).convert("RGBA")
        after_full.alpha_composite(patch_img, (int(round(x1 * scale)), int(round(y1 * scale))))
        after = after_full.crop((cx1, cy1, cx2, cy2))
        bw, bh = before.size
        side = Image.new("RGB", (bw * 2 + 16, bh), (24, 30, 42))
        side.paste(before.convert("RGB"), (0, 0))
        side.paste(after.convert("RGB"), (bw + 16, 0))
        side.save(compare_dir / f"{p['id']}_compare.png")


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate photorealistic local apparatus state patches from 4K diagram.")
    parser.add_argument(
        "--image",
        default="assets/diagrams/household-wiring-2/家庭配电线路示意图2_精修定稿_4K.webp",
        help="Path to 4K master diagram (WebP/PNG)",
    )
    parser.add_argument(
        "--out-dir",
        default="assets/diagrams/household-wiring-2",
        help="Directory to write state PNG patches",
    )
    parser.add_argument(
        "--compare-dir",
        default="",
        help="Optional directory to write before/after visual verification strips",
    )
    args = parser.parse_args()

    img_path = pathlib.Path(args.image).resolve()
    out_dir = pathlib.Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    img = Image.open(img_path).convert("RGBA")
    scale = img.width / 2560.0

    patches = [
        generate_breaker_off(img, scale, out_dir / "state_rcbo3_off.png"),
        generate_tv_off(img, scale, out_dir / "state_tv_off.png"),
        generate_switch_off(img, scale, out_dir / "state_switch2_off.png"),
        generate_bulb_off(img, scale, out_dir / "state_bulb2_off.png"),
    ]
    if args.compare_dir:
        save_comparisons(img, scale, out_dir, patches, pathlib.Path(args.compare_dir).resolve())

    print(f"[OK] Generated {len(patches)} state patches -> {out_dir}")
    for p in patches:
        print(f"  - {p['id']}: {p['file']} rect={p['rect']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

"""Render 3D apparatus nameplate & ceramic maker-stamp source textures.

Outputs version-controlled source PNGs into `assets/nameplates/`. Cross-machine
reproducibility is anchored on the committed PNG files (system font rasterizers
differ slightly across OSes); run this script on an authoring machine whenever
updating nameplate artwork, then rebuild and validate the `.glb` binaries.

Generated assets:
  1. `assets/nameplates/rheostat-v3-ceramic-albedo.png` (1024x1024)
     Glazed porcelain PBR albedo with baked contact AO and underglaze cobalt
     maker stamps on both exposed ceramic shoulders (visible from step 1 of
     assembly and all default 3D camera angles).
  2. `assets/nameplates/rheostat-v3-nameplate.png` (512x256)
     Brushed anodized-aluminum slider top rating & maker nameplate.
  3. `assets/nameplates/dc-motor-power-front.png` (1024x384)
     Integrated power-supply housing front panel texture with large, crisp
     brushed-aluminum maker nameplate fused directly into `PowerSupply_Housing`.
"""

from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT_DIR = ROOT / "assets" / "nameplates"

FONT_CANDIDATES = (
    Path("C:/Windows/Fonts/msyhbd.ttc"),
    Path("C:/Windows/Fonts/simhei.ttf"),
    Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc"),
    Path("/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc"),
    Path("/System/Library/Fonts/PingFang.ttc"),
)

# Geometry constants synced with `tools/blender/build_rheostat_v3.py`
CERAMIC_LENGTH = 7.36
COIL_LENGTH = 5.00
END_RING_OFFSET = COIL_LENGTH / 2.0 + 0.14  # 2.64
BRACKET_X = 3.54


def resolve_font_path() -> Path:
    for candidate in FONT_CANDIDATES:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(
        "No bold CJK system font found for nameplate rendering. Checked: "
        + ", ".join(str(p) for p in FONT_CANDIDATES)
    )


def draw_centered_text(
    draw: ImageDraw.ImageDraw,
    cx: float,
    cy: float,
    text: str,
    font: ImageFont.FreeTypeFont,
    fill: tuple[int, int, int],
    shadow: tuple[int, int, int] | None = None,
    shadow_dy: float = 2.0,
) -> None:
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    x = cx - tw / 2.0 - bbox[0]
    y = cy - th / 2.0 - bbox[1]
    if shadow is not None:
        draw.text((x, y + shadow_dy), text, font=font, fill=shadow)
    draw.text((x, y), text, font=font, fill=fill)


def create_brushed_plate(w: int, h: int) -> Image.Image:
    img = Image.new("RGB", (w, h), (22, 31, 46))
    px = img.load()
    assert px is not None
    for y in range(h):
        streak = int(5 * math.sin(y * 1.15) + 3 * math.cos(y * 0.37))
        for x in range(w):
            vign = int(4 * math.sin((x / w) * math.pi))
            r = max(14, min(48, 22 + streak + vign))
            g = max(20, min(58, 31 + streak + vign))
            b = max(30, min(72, 46 + streak + vign))
            px[x, y] = (r, g, b)

    draw = ImageDraw.Draw(img)
    draw.rectangle((10, 10, w - 11, h - 11), outline=(176, 194, 214), width=3)
    draw.rectangle((18, 18, w - 19, h - 19), outline=(92, 112, 138), width=1)
    for rx, ry in ((28, 28), (w - 29, 28), (28, h - 29), (w - 29, h - 29)):
        draw.ellipse((rx - 7, ry - 7, rx + 7, ry + 7), fill=(168, 182, 198), outline=(55, 68, 86), width=2)
        draw.ellipse((rx - 3, ry - 4, rx + 1, ry), fill=(230, 238, 248))
    return img


def build_rheostat_ceramic_albedo(font_path: Path) -> Path:
    """1024x1024 glazed porcelain PBR albedo with contact AO + underglaze cobalt shoulder stamps.

    UV mapping in `build_rheostat_v3.py`:
      - u = (v.x + CERAMIC_LENGTH / 2) / CERAMIC_LENGTH  -> Pillow x = u * (size - 1)
      - w = (atan2(v.z, -v.y) + pi) / (2 * pi)           -> Pillow y = (1 - w) * (size - 1)
    Front midline (-Y in Blender, +Z in Three.js) sits at w = 0.50 (y = 512).
    Exposed porcelain shoulders sit at x in [-3.34, -2.76] and [+2.76, +3.34]
    (between end clamps at +/-2.64 and cast-iron brackets at +/-3.54).
    """
    size = 1024
    img = Image.new("RGB", (size, size), (241, 240, 235))
    px = img.load()
    assert px is not None

    base_r, base_g, base_b = 0.945, 0.940, 0.922
    for py in range(size):
        # Convert Pillow top-down y back to Blender bottom-up UV v (= w)
        v = 1.0 - py / (size - 1)
        radial_grain = 0.005 * math.sin(v * math.pi * 14.0)
        for p_x in range(size):
            u = p_x / (size - 1)
            world_x = (u - 0.5) * CERAMIC_LENGTH
            ax = abs(world_x)

            bracket_ao = 1.0 - 0.30 * math.exp(-((ax - BRACKET_X) / 0.14) ** 2)
            ring_ao = 1.0 - 0.24 * math.exp(-((ax - END_RING_OFFSET) / 0.10) ** 2)
            under_coil_ao = 0.84 if ax < (COIL_LENGTH / 2.0 - 0.02) else 1.0
            glaze_band = 0.004 * math.sin(u * math.pi * 36.0)

            ao = bracket_ao * ring_ao * under_coil_ao
            r = int(round(max(0.0, min(1.0, (base_r + radial_grain + glaze_band) * ao)) * 255))
            g = int(round(max(0.0, min(1.0, (base_g + radial_grain + glaze_band) * ao)) * 255))
            b = int(round(max(0.0, min(1.0, (base_b + radial_grain + glaze_band) * ao)) * 255))
            px[p_x, py] = (r, g, b)

    draw = ImageDraw.Draw(img)
    # Industrial cobalt-blue underglaze ink (high contrast on white porcelain, authentic lab aesthetic)
    ink_primary = (20, 48, 96)
    ink_secondary = (36, 74, 134)
    ink_rule = (74, 114, 170)

    # Slightly above front midline (w ≈ 0.52 -> py ≈ 492) to face the default slightly-elevated front camera
    cy = 492

    # Left exposed ceramic shoulder: centered cleanly in [-3.40, -2.76] -> x = -3.09
    lx = ((-3.09 + CERAMIC_LENGTH / 2.0) / CERAMIC_LENGTH) * (size - 1)
    # Crisp cobalt-blue cartouche border on left porcelain shoulder (clean 2-line maker stamp, separate from 20Ω 2A rating)
    draw.rounded_rectangle((lx - 34, cy - 54, lx + 34, cy + 54), radius=6, outline=ink_rule, width=2)
    f_l_city = ImageFont.truetype(str(font_path), 15)
    f_l_name = ImageFont.truetype(str(font_path), 21)
    draw_centered_text(draw, lx, cy - 25, "广州番禺", f_l_city, ink_secondary)
    draw.line((lx - 23, cy - 4, lx + 23, cy - 4), fill=ink_rule, width=2)
    draw_centered_text(draw, lx, cy + 23, "王耀强", f_l_name, ink_primary)

    # Right exposed ceramic shoulder: centered cleanly in [+2.76, +3.40] -> x = +3.09
    rx = ((+3.09 + CERAMIC_LENGTH / 2.0) / CERAMIC_LENGTH) * (size - 1)
    draw.rounded_rectangle((rx - 34, cy - 54, rx + 34, cy + 54), radius=6, outline=ink_rule, width=2)
    f_r_handle = ImageFont.truetype(str(font_path), 17)
    f_r_cn = ImageFont.truetype(str(font_path), 23)
    draw_centered_text(draw, rx, cy - 25, "sciman", f_r_handle, ink_primary)
    draw.line((rx - 23, cy - 4, rx + 23, cy - 4), fill=ink_rule, width=2)
    draw_centered_text(draw, rx, cy + 23, "逸 居", f_r_cn, ink_primary)

    out = OUT_DIR / "rheostat-v3-ceramic-albedo.png"
    img.save(out, format="PNG", optimize=True)
    return out


def build_rheostat_v3_nameplate(font_path: Path) -> Path:
    w, h = 512, 256
    img = create_brushed_plate(w, h)
    draw = ImageDraw.Draw(img)
    f_rating = ImageFont.truetype(str(font_path), 78)
    f_maker = ImageFont.truetype(str(font_path), 34)
    draw_centered_text(draw, w / 2.0, 92, "20Ω  2A", f_rating, (242, 246, 252), shadow=(8, 13, 22))
    draw.line((58, 152, w - 58, 152), fill=(116, 138, 166), width=2)
    draw_centered_text(draw, w / 2.0, 194, "sciman逸居 · 王耀强", f_maker, (226, 206, 162), shadow=(8, 13, 22))
    out = OUT_DIR / "rheostat-v3-nameplate.png"
    img.save(out, format="PNG", optimize=True)
    return out


def build_dc_motor_power_front(font_path: Path) -> Path:
    """1024x384 integrated front-panel PBR texture mapped directly onto `PowerSupply_Housing`.

    Layout matches `build_dc_motor.py` front face (`width = 2.12`, `height = 0.54`):
      - Outer housing body dark brushed slate-navy across full canvas
      - Left/right margins (u < 0.19 and u > 0.81) sit behind polarity plates
      - Center region (u in [0.21, 0.79], v in [0.10, 0.90]) renders a large,
        high-contrast anodized brushed-aluminum maker plaque so it reads cleanly
        at default 1080p view without zooming and cannot be detached as a loose node.
    """
    w, h = 1024, 384
    img = Image.new("RGB", (w, h), (30, 41, 59))
    px = img.load()
    assert px is not None
    # Subtle matte housing grain across the whole shell
    for y in range(h):
        g_line = int(2 * math.sin(y * 0.9))
        for x in range(w):
            px[x, y] = (
                max(18, min(46, 30 + g_line)),
                max(26, min(58, 41 + g_line)),
                max(40, min(78, 59 + g_line)),
            )

    # Inset anodized aluminum maker nameplate occupying center 56% width x 82% height
    pl_x0, pl_y0 = 224, 32
    pl_x1, pl_y1 = w - 224, h - 32
    pl_w = pl_x1 - pl_x0
    pl_h = pl_y1 - pl_y0
    plate = create_brushed_plate(pl_w, pl_h)
    img.paste(plate, (pl_x0, pl_y0))

    draw = ImageDraw.Draw(img)
    cx = w / 2.0
    f_top = ImageFont.truetype(str(font_path), 76)
    f_bot = ImageFont.truetype(str(font_path), 62)
    draw_centered_text(draw, cx, pl_y0 + pl_h * 0.34, "sciman逸居", f_top, (242, 247, 255), shadow=(8, 13, 22), shadow_dy=3)
    draw.line((pl_x0 + 54, pl_y0 + pl_h * 0.55, pl_x1 - 54, pl_y0 + pl_h * 0.55), fill=(132, 158, 190), width=3)
    draw_centered_text(draw, cx, pl_y0 + pl_h * 0.74, "广州番禺王耀强", f_bot, (238, 214, 158), shadow=(8, 13, 22), shadow_dy=3)

    out = OUT_DIR / "dc-motor-power-front.png"
    img.save(out, format="PNG", optimize=True)
    return out


if __name__ == "__main__":
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    font = resolve_font_path()
    p1 = build_rheostat_ceramic_albedo(font)
    p2 = build_rheostat_v3_nameplate(font)
    p3 = build_dc_motor_power_front(font)
    print(
        f"[NAMEPLATES] font={font.name} | "
        f"{p1.name} ({p1.stat().st_size} B), "
        f"{p2.name} ({p2.stat().st_size} B), "
        f"{p3.name} ({p3.stat().st_size} B)"
    )

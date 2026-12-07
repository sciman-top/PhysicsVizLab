"""Render 3D apparatus nameplate, dual-channel PBR ORM laser-etching maps, and 2D pre-baked stamps.

Outputs version-controlled source PNGs into `assets/nameplates/`. Cross-machine
reproducibility is anchored on the committed PNG files (system font rasterizers
differ slightly across OSes); run this script on an authoring machine whenever
updating nameplate artwork, then rebuild and validate the `.glb` binaries.

Generated assets (all sourced from `src/design/attribution.json`):
  1. `assets/nameplates/rheostat-v3-ceramic-albedo.png` (1024x1024 RGB)
     Glazed porcelain PBR albedo with baked contact AO, underglaze cobalt
     shoulder maker stamps, 8x8 DCT blind forensic watermark & PNG metadata.
  2. `assets/nameplates/rheostat-v3-ceramic-orm.png` (1024x1024 RGB glTF ORM)
     Dual-channel roughness laser-etching map (R=1.0, G=Roughness, B=Metallic=0.0):
     smooth porcelain glaze (0.16) vs matte etched shoulder stamp strokes (0.50).
  3. `assets/nameplates/rheostat-v3-nameplate.png` (512x256 RGB)
     Brushed anodized-aluminum slider top rating & maker nameplate + DCT blind watermark.
  4. `assets/nameplates/dc-motor-power-front.png` (1024x384 RGB)
     Integrated power-supply housing front panel texture with brushed-aluminum
     maker nameplate + DCT blind watermark & PNG metadata.
  5. `assets/nameplates/dc-motor-power-front-orm.png` (1024x384 RGB glTF ORM)
     Dual-channel metallic/roughness map (R=1.0, G=Roughness, B=Metallic):
     anodized brushed aluminum plaque vs matte laser-etched maker lettering.
  6. `assets/nameplates/joule-wall-stamp.png` (420x60 RGBA)
     Pre-baked transparent laser-etched steel maker stamp for `JouleDrudeCanvas.tsx`
     (eliminates plain-text `fillText` vulnerability to HTML text search/replace).
  7. `assets/nameplates/quad-center-plaque.png` (360x44 RGBA)
     Pre-baked anodized brushed-metal center cross-junction plaque for
     `RheostatQuad2D.tsx` (eliminates plain-text `fillText` & edge-crop vulnerability).
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from blind_watermark import (  # noqa: E402
    DEFAULT_PAYLOAD,
    build_png_metadata,
    embed_watermark,
    extract_watermark,
)

ROOT = SCRIPT_DIR.parents[1]
OUT_DIR = ROOT / "assets" / "nameplates"
ATTRIBUTION = json.loads((ROOT / "src" / "design" / "attribution.json").read_text(encoding="utf-8"))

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
    fill: tuple[int, ...],
    shadow: tuple[int, ...] | None = None,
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


def save_watermarked_rgb(img: Image.Image, out: Path, title: str) -> dict:
    wm_img, stats = embed_watermark(img)
    verify = extract_watermark(wm_img)
    if not verify.get("valid") or verify.get("payload") != DEFAULT_PAYLOAD:
        raise RuntimeError(f"Blind watermark self-check failed for {out.name}: {verify}")
    wm_img.save(out, format="PNG", optimize=True, pnginfo=build_png_metadata(title))
    return {**stats, "confidence": verify["confidence"]}


def build_rheostat_ceramic_textures(font_path: Path) -> tuple[Path, Path, dict]:
    """1024x1024 glazed porcelain PBR albedo + paired glTF ORM roughness etching map.

    UV mapping in `build_rheostat_v3.py`:
      - u = (v.x + CERAMIC_LENGTH / 2) / CERAMIC_LENGTH  -> Pillow x = u * (size - 1)
      - w = (atan2(v.z, -v.y) + pi) / (2 * pi)           -> Pillow y = (1 - w) * (size - 1)
    Front midline (-Y in Blender, +Z in Three.js) sits at w = 0.50 (y = 512).
    Exposed porcelain shoulders sit at x in [-3.34, -2.76] and [+2.76, +3.34].
    """
    size = 1024
    albedo = Image.new("RGB", (size, size), (241, 240, 235))
    px = albedo.load()
    assert px is not None

    # glTF ORM: R=255 (AO=1.0), G=41 (Roughness≈0.16 smooth glaze), B=0 (Metallic=0.0 dielectric)
    orm = Image.new("RGB", (size, size), (255, 41, 0))
    orm_px = orm.load()
    assert orm_px is not None

    base_r, base_g, base_b = 0.945, 0.940, 0.922
    for py in range(size):
        v = 1.0 - py / (size - 1)
        radial_grain = 0.005 * math.sin(v * math.pi * 14.0)
        rough_micro = int(round(3.0 * math.sin(v * math.pi * 18.0)))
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

            base_rough = 41 + rough_micro + (8 if ax < (COIL_LENGTH / 2.0 - 0.02) else 0)
            orm_px[p_x, py] = (255, max(28, min(72, base_rough)), 0)

    draw_a = ImageDraw.Draw(albedo)
    draw_o = ImageDraw.Draw(orm)

    ink_primary = (20, 48, 96)
    ink_secondary = (36, 74, 134)
    ink_rule = (74, 114, 170)

    # Matte laser-etched ceramic glaze in ORM (G=136 -> roughness ≈ 0.53, B=0 dielectric)
    etch_primary = (255, 138, 0)
    etch_rule = (255, 112, 0)

    cy = 492
    lx = ((-3.09 + CERAMIC_LENGTH / 2.0) / CERAMIC_LENGTH) * (size - 1)
    rx = ((+3.09 + CERAMIC_LENGTH / 2.0) / CERAMIC_LENGTH) * (size - 1)

    f_l_city = ImageFont.truetype(str(font_path), 15)
    f_l_name = ImageFont.truetype(str(font_path), 21)
    f_r_handle = ImageFont.truetype(str(font_path), 17)
    f_r_cn = ImageFont.truetype(str(font_path), 23)

    # Draw matching shoulder stamps on BOTH Albedo (underglaze cobalt) and ORM (matte glaze etching)
    for draw, c_pri, c_sec, c_rule in (
        (draw_a, ink_primary, ink_secondary, ink_rule),
        (draw_o, etch_primary, etch_primary, etch_rule),
    ):
        draw.rounded_rectangle((lx - 34, cy - 54, lx + 34, cy + 54), radius=6, outline=c_rule, width=2)
        draw_centered_text(draw, lx, cy - 25, "广州番禺", f_l_city, c_sec)
        draw.line((lx - 23, cy - 4, lx + 23, cy - 4), fill=c_rule, width=2)
        draw_centered_text(draw, lx, cy + 23, "王耀强", f_l_name, c_pri)

        draw.rounded_rectangle((rx - 34, cy - 54, rx + 34, cy + 54), radius=6, outline=c_rule, width=2)
        draw_centered_text(draw, rx, cy - 25, "sciman", f_r_handle, c_pri)
        draw.line((rx - 23, cy - 4, rx + 23, cy - 4), fill=c_rule, width=2)
        draw_centered_text(draw, rx, cy + 23, "逸 居", f_r_cn, c_pri)

    out_albedo = OUT_DIR / "rheostat-v3-ceramic-albedo.png"
    out_orm = OUT_DIR / "rheostat-v3-ceramic-orm.png"
    wm_stats = save_watermarked_rgb(albedo, out_albedo, "Rheostat V3 Ceramic Albedo & Underglaze Maker Stamp")
    orm.save(
        out_orm,
        format="PNG",
        optimize=True,
        pnginfo=build_png_metadata("Rheostat V3 Ceramic ORM Roughness Etching Map"),
    )
    return out_albedo, out_orm, wm_stats


def build_rheostat_v3_nameplate(font_path: Path) -> tuple[Path, dict]:
    w, h = 512, 256
    img = create_brushed_plate(w, h)
    draw = ImageDraw.Draw(img)
    f_rating = ImageFont.truetype(str(font_path), 78)
    f_maker = ImageFont.truetype(str(font_path), 34)
    draw_centered_text(draw, w / 2.0, 92, "20Ω  2A", f_rating, (242, 246, 252), shadow=(8, 13, 22))
    draw.line((58, 152, w - 58, 152), fill=(116, 138, 166), width=2)
    draw_centered_text(draw, w / 2.0, 194, "sciman逸居 · 王耀强", f_maker, (226, 206, 162), shadow=(8, 13, 22))
    out = OUT_DIR / "rheostat-v3-nameplate.png"
    wm_stats = save_watermarked_rgb(img, out, "Rheostat V3 Slider Nameplate")
    return out, wm_stats


def build_dc_motor_power_front_textures(font_path: Path) -> tuple[Path, Path, dict]:
    """1024x384 integrated front-panel Albedo + paired glTF ORM metallic/roughness laser-etching map."""
    w, h = 1024, 384
    albedo = Image.new("RGB", (w, h), (30, 41, 59))
    px = albedo.load()
    assert px is not None

    # Housing shell ORM: R=255, G=108 (roughness≈0.42 satin paint), B=56 (metallic≈0.22)
    orm = Image.new("RGB", (w, h), (255, 108, 56))
    orm_px = orm.load()
    assert orm_px is not None

    pl_x0, pl_y0 = 224, 32
    pl_x1, pl_y1 = w - 224, h - 32
    pl_w = pl_x1 - pl_x0
    pl_h = pl_y1 - pl_y0

    for y in range(h):
        g_line = int(2 * math.sin(y * 0.9))
        brush_r = int(round(7.0 * math.sin(y * 1.15) + 4.0 * math.cos(y * 0.37)))
        for x in range(w):
            px[x, y] = (
                max(18, min(46, 30 + g_line)),
                max(26, min(58, 41 + g_line)),
                max(40, min(78, 59 + g_line)),
            )
            if pl_x0 <= x < pl_x1 and pl_y0 <= y < pl_y1:
                # Anodized brushed aluminum plaque: smoother (G≈0.25) & metallic (B≈0.72)
                orm_px[x, y] = (255, max(48, min(84, 64 + brush_r)), 184)
            else:
                orm_px[x, y] = (255, max(96, min(122, 108 + g_line)), 56)

    plate = create_brushed_plate(pl_w, pl_h)
    albedo.paste(plate, (pl_x0, pl_y0))

    draw_a = ImageDraw.Draw(albedo)
    draw_o = ImageDraw.Draw(orm)

    cx = w / 2.0
    f_top = ImageFont.truetype(str(font_path), 76)
    f_bot = ImageFont.truetype(str(font_path), 62)

    draw_centered_text(draw_a, cx, pl_y0 + pl_h * 0.34, "sciman逸居", f_top, (242, 247, 255), shadow=(8, 13, 22), shadow_dy=3)
    draw_a.line((pl_x0 + 54, pl_y0 + pl_h * 0.55, pl_x1 - 54, pl_y0 + pl_h * 0.55), fill=(132, 158, 190), width=3)
    draw_centered_text(draw_a, cx, pl_y0 + pl_h * 0.74, "广州番禺王耀强", f_bot, (238, 214, 158), shadow=(8, 13, 22), shadow_dy=3)

    # Mirror the plaque frame, rivets & laser-etched lettering into the ORM map:
    # Laser-etched strokes are matte (G=168 -> roughness ≈ 0.66) & de-metallicized (B=46 -> metallic ≈ 0.18).
    etch_orm = (255, 168, 46)
    frame_orm = (255, 136, 110)
    draw_o.rectangle((pl_x0 + 10, pl_y0 + 10, pl_x1 - 11, pl_y1 - 11), outline=frame_orm, width=3)
    draw_centered_text(draw_o, cx, pl_y0 + pl_h * 0.34, "sciman逸居", f_top, etch_orm)
    draw_o.line((pl_x0 + 54, pl_y0 + pl_h * 0.55, pl_x1 - 54, pl_y0 + pl_h * 0.55), fill=frame_orm, width=3)
    draw_centered_text(draw_o, cx, pl_y0 + pl_h * 0.74, "广州番禺王耀强", f_bot, etch_orm)

    out_albedo = OUT_DIR / "dc-motor-power-front.png"
    out_orm = OUT_DIR / "dc-motor-power-front-orm.png"
    wm_stats = save_watermarked_rgb(albedo, out_albedo, "DC Motor Power Supply Integrated Front Nameplate")
    orm.save(
        out_orm,
        format="PNG",
        optimize=True,
        pnginfo=build_png_metadata("DC Motor Power Supply ORM Laser-Etching Map"),
    )
    return out_albedo, out_orm, wm_stats


def build_joule_wall_stamp(font_path: Path) -> Path:
    """420x60 RGBA transparent laser-etched steel stamp for `JouleDrudeCanvas.tsx`."""
    w, h = 420, 60
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    stamp_text = ATTRIBUTION["canvasStamp"]
    font = ImageFont.truetype(str(font_path), 30)

    # Subtle machined recess groove & laser-etched dark steel lettering with lower silver bevel
    draw.rounded_rectangle((4, 6, w - 5, h - 7), radius=8, outline=(15, 23, 42, 72), width=2)
    draw.rounded_rectangle((6, 8, w - 7, h - 5), radius=7, outline=(241, 245, 249, 86), width=1)
    draw_centered_text(
        draw,
        w / 2.0,
        h / 2.0 - 1,
        stamp_text,
        font,
        fill=(15, 23, 42, 232),
        shadow=(241, 245, 249, 196),
        shadow_dy=2.0,
    )
    out = OUT_DIR / "joule-wall-stamp.png"
    img.save(out, format="PNG", optimize=True, pnginfo=build_png_metadata("Joule Law Conductor Wall Engraved Stamp"))
    return out


def build_quad_center_plaque(font_path: Path) -> Path:
    """360x44 RGBA brushed anodized center cross-junction plaque for `RheostatQuad2D.tsx`."""
    w, h = 360, 44
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    stamp_text = ATTRIBUTION["canvasStamp"]
    font = ImageFont.truetype(str(font_path), 22)

    # Rounded dark anodized badge with subtle horizontal metallic sheen + micro-rivets
    draw.rounded_rectangle((2, 2, w - 3, h - 3), radius=10, fill=(10, 20, 36, 238), outline=(71, 108, 148, 220), width=2)
    draw.rounded_rectangle((5, 5, w - 6, h - 6), radius=8, outline=(148, 184, 218, 72), width=1)
    for rx, ry in ((14, h // 2), (w - 15, h // 2)):
        draw.ellipse((rx - 3, ry - 3, rx + 3, ry + 3), fill=(148, 163, 184, 210), outline=(15, 23, 42, 220), width=1)
    draw_centered_text(
        draw,
        w / 2.0,
        h / 2.0 - 0.5,
        stamp_text,
        font,
        fill=(216, 228, 242, 236),
        shadow=(2, 6, 23, 215),
        shadow_dy=1.5,
    )
    out = OUT_DIR / "quad-center-plaque.png"
    img.save(out, format="PNG", optimize=True, pnginfo=build_png_metadata("Rheostat 2D Quad Center Maker Plaque"))
    return out


if __name__ == "__main__":
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    font = resolve_font_path()
    p1, p1_orm, s1 = build_rheostat_ceramic_textures(font)
    p2, s2 = build_rheostat_v3_nameplate(font)
    p3, p3_orm, s3 = build_dc_motor_power_front_textures(font)
    p4 = build_joule_wall_stamp(font)
    p5 = build_quad_center_plaque(font)
    print(
        f"[NAMEPLATES] font={font.name} | "
        f"{p1.name} ({p1.stat().st_size} B, PSNR={s1['psnrDb']} dB, conf={s1['confidence']}), "
        f"{p1_orm.name} ({p1_orm.stat().st_size} B), "
        f"{p2.name} ({p2.stat().st_size} B, PSNR={s2['psnrDb']} dB, conf={s2['confidence']}), "
        f"{p3.name} ({p3.stat().st_size} B, PSNR={s3['psnrDb']} dB, conf={s3['confidence']}), "
        f"{p3_orm.name} ({p3_orm.stat().st_size} B), "
        f"{p4.name} ({p4.stat().st_size} B), "
        f"{p5.name} ({p5.stat().st_size} B)"
    )

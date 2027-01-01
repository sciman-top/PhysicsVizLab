"""Render 3D apparatus nameplate, dual-channel PBR ORM laser-etching maps, and 2D pre-baked stamps.

Renders into a scratch directory first, then publishes into the version-controlled
`assets/nameplates/` (ADR-072):
  - a texture that does not exist yet is created;
  - a texture whose rerender is byte-identical is left alone;
  - a texture whose rerender differs is NOT overwritten: it is parked in
    `_external/nameplates-staging/` (gitignored) and the run exits non-zero.
    Pass `--write` to adopt the rerender deliberately, then rebuild and validate
    the `.glb` binaries.

The guard exists because cross-machine reproducibility is anchored on the
committed PNG files (system font rasterizers differ across OSes): an accidental
rerun must never change delivered pixels.

Generated assets (all sourced from `src/design/attribution.json`; each carries
PNG iTXt metadata for title, author, copyright, license with URL and software,
and no blind watermark since ADR-057):
  1. `assets/nameplates/rheostat-v3-ceramic-albedo.png` (1024x1024 RGB)
     Glazed porcelain PBR albedo with baked contact AO, underglaze cobalt
     shoulder maker stamps & PNG metadata.
  2. `assets/nameplates/rheostat-v3-ceramic-orm.png` (1024x1024 RGB glTF ORM)
     Dual-channel roughness laser-etching map (R=1.0, G=Roughness, B=Metallic=0.0):
     smooth porcelain glaze (0.16) vs matte etched shoulder stamp strokes (0.50).
  3. `assets/nameplates/rheostat-v3-nameplate.png` (512x256 RGB)
     Brushed anodized-aluminum slider top rating & maker nameplate.
  4. `assets/nameplates/dc-motor-power-front.png` (1024x384 RGB)
     Integrated power-supply housing front panel texture with brushed-aluminum
     maker nameplate & PNG metadata.
  5. `assets/nameplates/dc-motor-power-front-orm.png` (1024x384 RGB glTF ORM)
     Dual-channel metallic/roughness map (R=1.0, G=Roughness, B=Metallic):
     anodized brushed aluminum plaque vs matte laser-etched maker lettering.
  6. `assets/nameplates/joule-wall-stamp.png` (1920x56 RGB)
     Pre-baked full-span brushed metallic lower conductor wall with centered
     laser-etched maker engraving for `JouleDrudeCanvas.tsx` (integral structural
     wall geometry: removing the inlined Base64 PNG breaks the conductor wall
     itself, while centering resists edge cropping and corner stickers).
  7. `assets/nameplates/quad-center-plaque.png` (1024x64 RGB)
     Pre-baked anodized brushed-metal center cross-divider bridge & riveted
     maker plaque for `RheostatQuad2D.tsx` (integral 2x2 divider bridge: resists
     text replacement, Base64 removal & edge cropping).
  8. `assets/nameplates/convex-lens-bench-plaque.png` (1024x128 RGB)
     Anodized titanium-navy optical-bench maker nameplate with laser-etched
     author attribution for `opticalBenchBuilder.ts`, `ModeB2DRayLocusCanvas.tsx`,
     and `build_convex_lens_bench.py`.
  9. `assets/nameplates/magnetic-field-plaque.png` (512x128 RGB)
     Brushed dark-slate riveted maker plaque shared by `build_magnetic_field.py`
     and `build_solenoid_ampere.py`.
"""

from __future__ import annotations

import argparse
import json
import math
import shutil
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, PngImagePlugin

SCRIPT_DIR = Path(__file__).resolve().parent
ROOT = SCRIPT_DIR.parents[1]
COMMITTED_DIR = ROOT / "assets" / "nameplates"
STAGING_DIR = ROOT / "_external" / "nameplates-staging"
# Builders write to OUT_DIR. `__main__` points it at a scratch directory so a
# rerender can never replace the committed textures in place (ADR-072).
OUT_DIR = COMMITTED_DIR
ATTRIBUTION = json.loads((ROOT / "src" / "design" / "attribution.json").read_text(encoding="utf-8"))


def build_png_metadata(title: str) -> PngImagePlugin.PngInfo:
    # Same five fields the retired watermark stage used to write (ADR-073 keeps
    # them under test in `src/contracts/attribution.test.ts`). `add_text` stores
    # Latin-1 values as tEXt and falls back to iTXt, which is the chunk layout of
    # the committed files; `add_itxt` alone would rewrite every file.
    info = PngImagePlugin.PngInfo()
    content = ATTRIBUTION["licenses"]["content"]
    info.add_text("Title", title)
    info.add_text("Author", ATTRIBUTION["author"]["metaAuthor"])
    info.add_text("Copyright", ATTRIBUTION["licenses"]["assetCopyright"])
    info.add_text("License", f'{content["name"]} ({content["url"]})')
    info.add_text("Software", "PhysicsVizLab tools/models/render-nameplates.py")
    return info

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


def save_with_metadata(img: Image.Image, out: Path, title: str) -> dict:
    img.save(out, format="PNG", optimize=True, pnginfo=build_png_metadata(title))
    return {"bytes": out.stat().st_size}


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
    stats = save_with_metadata(albedo, out_albedo, "Rheostat V3 Ceramic Albedo & Underglaze Maker Stamp")
    orm.save(
        out_orm,
        format="PNG",
        optimize=True,
        pnginfo=build_png_metadata("Rheostat V3 Ceramic ORM Roughness Etching Map"),
    )
    return out_albedo, out_orm, stats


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
    stats = save_with_metadata(img, out, "Rheostat V3 Slider Nameplate")
    return out, stats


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
    stats = save_with_metadata(albedo, out_albedo, "DC Motor Power Supply Integrated Front Nameplate")
    orm.save(
        out_orm,
        format="PNG",
        optimize=True,
        pnginfo=build_png_metadata("DC Motor Power Supply ORM Laser-Etching Map"),
    )
    return out_albedo, out_orm, stats


def _lerp_rgb_stops(t: float, stops: tuple[tuple[float, tuple[int, int, int]], ...]) -> tuple[int, int, int]:
    if t <= stops[0][0]:
        return stops[0][1]
    for i in range(len(stops) - 1):
        t0, c0 = stops[i]
        t1, c1 = stops[i + 1]
        if t <= t1:
            u = 0.0 if t1 <= t0 else (t - t0) / (t1 - t0)
            return (
                int(round(c0[0] + (c1[0] - c0[0]) * u)),
                int(round(c0[1] + (c1[1] - c0[1]) * u)),
                int(round(c0[2] + (c1[2] - c0[2]) * u)),
            )
    return stops[-1][1]


def build_joule_wall_stamp(font_path: Path) -> tuple[Path, dict]:
    """1920x56 RGB full-span brushed steel lower conductor wall + centered maker engraving."""
    w, h = 1920, 56
    img = Image.new("RGB", (w, h), (12, 20, 36))
    px = img.load()
    assert px is not None

    # Exact lower-wall metallic gradient palette synced with `src/render/JouleDrudeCanvas.tsx`
    stops = (
        (0.00, (9, 17, 31)),
        (0.14, (30, 41, 59)),
        (0.38, (100, 116, 139)),
        (0.50, (226, 232, 240)),
        (0.58, (148, 163, 184)),
        (0.82, (51, 65, 85)),
        (1.00, (12, 20, 36)),
    )
    for y in range(h):
        t = y / max(1, h - 1)
        br, bg, bb = _lerp_rgb_stops(t, stops)
        grain = int(round(4.0 * math.sin(y * 1.35) + 2.0 * math.cos(y * 0.55)))
        if abs(y - int(round(h * 0.34))) <= 1 or y == int(round(h * 0.64)):
            grain += 9
        for x in range(w):
            sheen = int(round(5.0 * math.sin((x / w) * math.pi)))
            px[x, y] = (
                max(0, min(255, br + grain + sheen)),
                max(0, min(255, bg + grain + sheen)),
                max(0, min(255, bb + grain + sheen)),
            )

    draw = ImageDraw.Draw(img)
    # Subtle end-clamp machining seams along the conductor wall
    for seam_x in (96, 108, w - 109, w - 97):
        draw.line((seam_x, 3, seam_x, h - 4), fill=(26, 36, 54), width=2)
        draw.line((seam_x + 2, 3, seam_x + 2, h - 4), fill=(196, 208, 224), width=1)

    # Horizontally centered machined recess & laser-etched maker plate (resists edge cropping & corner stickers)
    cx = w / 2.0
    cy = h / 2.0
    plate_half_w = 248
    x0, y0, x1, y1 = int(cx - plate_half_w), 7, int(cx + plate_half_w), h - 8
    draw.rounded_rectangle((x0, y0, x1, y1), radius=8, outline=(24, 34, 52), width=2)
    draw.rounded_rectangle((x0 + 2, y0 + 2, x1 - 2, y1 - 1), radius=7, outline=(228, 236, 246), width=1)
    for rx in (x0 + 18, x1 - 18):
        draw.ellipse((rx - 4, int(cy) - 4, rx + 4, int(cy) + 4), fill=(72, 86, 108), outline=(18, 26, 40), width=1)
        draw.ellipse((rx - 2, int(cy) - 2, rx + 1, int(cy) + 1), fill=(214, 224, 238))

    stamp_text = ATTRIBUTION["canvasStamp"]
    font = ImageFont.truetype(str(font_path), 27)
    draw_centered_text(
        draw,
        cx,
        cy - 0.5,
        stamp_text,
        font,
        fill=(14, 22, 38),
        shadow=(236, 242, 250),
        shadow_dy=1.5,
    )
    out = OUT_DIR / "joule-wall-stamp.png"
    stats = save_with_metadata(img, out, "Joule Law Integral Lower Conductor Wall & Maker Engraving")
    return out, stats


def build_quad_center_plaque(font_path: Path) -> tuple[Path, dict]:
    """1024x64 RGB anodized center cross-divider bridge & riveted maker plaque."""
    w, h = 1024, 64
    img = Image.new("RGB", (w, h), (10, 21, 38))
    px = img.load()
    assert px is not None

    # Full-span anodized aluminum horizontal divider bridge seamlessly blending into #0a1526 canvas backdrop
    for y in range(h):
        dist_mid = abs(y - (h - 1) / 2.0) / ((h - 1) / 2.0)
        rail_blend = max(0.0, 1.0 - max(0.0, dist_mid - 0.35) / 0.65)
        streak = 4.0 * math.sin(y * 1.15) + 2.0 * math.cos(y * 0.42)
        for x in range(w):
            # Tapered anodized bar intensity peaks across central plaque span
            dx = abs(x - w / 2.0) / (w / 2.0)
            span_boost = 1.0 - 0.35 * (dx ** 1.6)
            r = int(round(10 + (18 + streak) * rail_blend * span_boost))
            g = int(round(21 + (28 + streak) * rail_blend * span_boost))
            b = int(round(38 + (42 + streak) * rail_blend * span_boost))
            px[x, y] = (max(6, min(92, r)), max(14, min(116, g)), max(26, min(148, b)))

    draw = ImageDraw.Draw(img)
    # Structural brushed-metal rail seams extending left & right across the 2x2 divider gap
    draw.line((16, 16, w - 17, 16), fill=(52, 82, 116), width=2)
    draw.line((16, h - 17, w - 17, h - 17), fill=(36, 58, 86), width=2)
    draw.line((28, h // 2, w - 29, h // 2), fill=(76, 114, 156), width=1)
    for cap_x in (24, w - 25):
        draw.ellipse((cap_x - 5, h // 2 - 5, cap_x + 5, h // 2 + 5), fill=(116, 142, 172), outline=(14, 24, 42), width=2)

    # Flush-mounted central machined maker plaque (base luminance kept >= 22 so it never clips to pure black)
    pl_x0, pl_y0, pl_x1, pl_y1 = 224, 5, w - 224, h - 6
    draw.rounded_rectangle((pl_x0, pl_y0, pl_x1, pl_y1), radius=12, fill=(22, 36, 58), outline=(92, 134, 178), width=2)
    draw.rounded_rectangle((pl_x0 + 4, pl_y0 + 4, pl_x1 - 4, pl_y1 - 4), radius=9, outline=(148, 184, 218), width=1)
    for rx, ry in ((pl_x0 + 18, h // 2), (pl_x1 - 18, h // 2)):
        draw.ellipse((rx - 5, ry - 5, rx + 5, ry + 5), fill=(156, 174, 196), outline=(12, 22, 38), width=2)
        draw.ellipse((rx - 2, ry - 3, rx + 1, ry), fill=(230, 238, 248))

    stamp_text = ATTRIBUTION["canvasStamp"]
    font = ImageFont.truetype(str(font_path), 29)
    draw_centered_text(
        draw,
        w / 2.0,
        h / 2.0 - 0.5,
        stamp_text,
        font,
        fill=(224, 235, 248),
        shadow=(4, 10, 24),
        shadow_dy=2.0,
    )
    out = OUT_DIR / "quad-center-plaque.png"
    stats = save_with_metadata(img, out, "Rheostat 2D Quad Integral Center Divider Bridge & Maker Plaque")
    return out, stats


def build_convex_lens_bench_plaque(font_path: Path) -> tuple[Path, dict]:
    """1024x128 RGB dark anodized optical-bench maker nameplate with laser-etched attribution."""
    w, h = 1024, 128
    img = Image.new("RGB", (w, h), (15, 23, 38))
    px = img.load()
    assert px is not None
    for y in range(h):
        streak = int(3 * math.sin(y * 0.95) + 2 * math.cos(y * 0.34))
        vign_y = int(4 * math.sin((y / max(1, h - 1)) * math.pi))
        for x in range(w):
            vign_x = int(5 * math.sin((x / max(1, w - 1)) * math.pi))
            r = max(10, min(42, 13 + streak + vign_x + vign_y))
            g = max(16, min(54, 21 + streak + vign_x + vign_y))
            b = max(28, min(74, 34 + streak + vign_x + vign_y))
            px[x, y] = (r, g, b)

    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((6, 6, w - 7, h - 7), radius=14, outline=(126, 152, 184), width=3)
    draw.rounded_rectangle((14, 14, w - 15, h - 15), radius=10, outline=(62, 84, 114), width=1)
    for rx, ry in ((34, 34), (w - 35, 34), (34, h - 35), (w - 35, h - 35)):
        draw.ellipse((rx - 8, ry - 8, rx + 8, ry + 8), fill=(154, 170, 192), outline=(28, 40, 58), width=2)
        draw.ellipse((rx - 3, ry - 4, rx + 1, ry), fill=(228, 236, 246))

    stamp_text = ATTRIBUTION["canvasStamp"]
    font = ImageFont.truetype(str(font_path), 46)
    draw_centered_text(
        draw,
        w / 2.0,
        h / 2.0 - 2.0,
        stamp_text,
        font,
        fill=(226, 236, 248),
        shadow=(5, 10, 20),
        shadow_dy=2.5,
    )
    out = OUT_DIR / "convex-lens-bench-plaque.png"
    stats = save_with_metadata(img, out, "Optical Bench Integral Maker Nameplate")
    return out, stats


def build_magnetic_field_plaque(font_path: Path) -> tuple[Path, dict]:
    """512x128 RGB dark-slate riveted maker plaque shared by magnetic-field & solenoid-ampere GLBs."""
    w, h = 512, 128
    img = Image.new("RGB", (w, h), (42, 52, 64))
    px = img.load()
    assert px is not None
    for y in range(h):
        lift = int(12 * (1.0 - abs(y / (h - 1) - 0.5) * 2.0))
        color = (42 + lift, 52 + lift, 64 + lift)
        for x in range(w):
            px[x, y] = color

    draw = ImageDraw.Draw(img)
    draw.rectangle((4, 4, w - 5, h - 5), outline=(185, 198, 214), width=2)
    draw.rectangle((10, 10, w - 11, h - 11), outline=(140, 156, 176), width=1)
    for rx, ry in ((22, 22), (w - 22, 22), (22, h - 22), (w - 22, h - 22)):
        draw.ellipse((rx - 5, ry - 5, rx + 5, ry + 5), fill=(195, 206, 220), outline=(95, 110, 128), width=1)

    f_top = ImageFont.truetype(str(font_path), 38)
    f_bot = ImageFont.truetype(str(font_path), 34)
    top_text = ATTRIBUTION["author"]["displayName"]
    bot_text = ATTRIBUTION["author"]["brandName"]
    bb_top = draw.textbbox((0, 0), top_text, font=f_top)
    bb_bot = draw.textbbox((0, 0), bot_text, font=f_bot)
    draw.text(((w - (bb_top[2] - bb_top[0])) // 2 - bb_top[0], 21), top_text, font=f_top, fill=(235, 240, 246))
    draw.text(((w - (bb_bot[2] - bb_bot[0])) // 2 - bb_bot[0], 66), bot_text, font=f_bot, fill=(214, 224, 236))

    out = OUT_DIR / "magnetic-field-plaque.png"
    stats = save_with_metadata(img, out, "PhysicsVizLab Magnetic Field Apparatus Maker Plaque")
    return out, stats


def publish(rendered_dir: Path, allow_overwrite: bool) -> list[str]:
    """Move rendered PNGs into ``assets/nameplates/`` and return the names parked in staging."""
    COMMITTED_DIR.mkdir(parents=True, exist_ok=True)
    parked: list[str] = []
    for src in sorted(rendered_dir.glob("*.png")):
        dst = COMMITTED_DIR / src.name
        if not dst.exists():
            shutil.move(str(src), str(dst))
            status = "created"
        elif dst.read_bytes() == src.read_bytes():
            status = "unchanged"
        elif allow_overwrite:
            shutil.move(str(src), str(dst))
            status = "overwrote"
        else:
            STAGING_DIR.mkdir(parents=True, exist_ok=True)
            shutil.move(str(src), str(STAGING_DIR / src.name))
            status = "parked"
            parked.append(src.name)
        print(f"[NAMEPLATES] {status} {src.name}")
    return parked


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Render nameplate textures without ever overwriting committed art by accident."
    )
    parser.add_argument(
        "--write",
        action="store_true",
        help="adopt a rerender that differs from the committed PNG instead of parking it in _external/nameplates-staging/",
    )
    args = parser.parse_args()

    OUT_DIR = Path(tempfile.mkdtemp(prefix="pvl-nameplates-"))
    try:
        font = resolve_font_path()
        p1, p1_orm, s1 = build_rheostat_ceramic_textures(font)
        p2, s2 = build_rheostat_v3_nameplate(font)
        p3, p3_orm, s3 = build_dc_motor_power_front_textures(font)
        p4, s4 = build_joule_wall_stamp(font)
        p5, s5 = build_quad_center_plaque(font)
        p6, s6 = build_convex_lens_bench_plaque(font)
        p7, s7 = build_magnetic_field_plaque(font)
        print(
            f"[NAMEPLATES] font={font.name} | "
            f"{p1.name} ({s1['bytes']} B), "
            f"{p1_orm.name} ({p1_orm.stat().st_size} B), "
            f"{p2.name} ({s2['bytes']} B), "
            f"{p3.name} ({s3['bytes']} B), "
            f"{p3_orm.name} ({p3_orm.stat().st_size} B), "
            f"{p4.name} ({s4['bytes']} B), "
            f"{p5.name} ({s5['bytes']} B), "
            f"{p6.name} ({s6['bytes']} B), "
            f"{p7.name} ({s7['bytes']} B)"
        )
        parked = publish(OUT_DIR, args.write)
    finally:
        shutil.rmtree(OUT_DIR, ignore_errors=True)
    if args.write:
        # Every differing texture has just been adopted, so staged copies are stale.
        for stale in STAGING_DIR.glob("*.png"):
            stale.unlink()
    if parked:
        sys.exit(
            "[NAMEPLATES] rerender differs from the committed textures; nothing was overwritten: "
            + ", ".join(parked)
            + f". Compare them in {STAGING_DIR.relative_to(ROOT).as_posix()}/ and rerun with --write to adopt."
        )

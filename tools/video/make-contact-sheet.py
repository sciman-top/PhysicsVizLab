#!/usr/bin/env python3
"""Combine per-shot keyframes or snapshot manifests into an annotated visual QA contact sheet."""

from __future__ import annotations

import argparse
import json
import math
import pathlib
import re
import sys
from PIL import Image, ImageDraw, ImageFont


def load_cjk_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        pathlib.Path("C:/Windows/Fonts/msyhbd.ttc"),
        pathlib.Path("C:/Windows/Fonts/msyh.ttc"),
        pathlib.Path("C:/Windows/Fonts/simhei.ttf"),
        pathlib.Path("/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"),
        pathlib.Path("/System/Library/Fonts/PingFang.ttc"),
    ]
    for path in candidates:
        if path.exists():
            try:
                return ImageFont.truetype(str(path), size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def truncate_text(text: str, max_chars: int) -> str:
    clean = " ".join(str(text or "").split())
    if len(clean) <= max_chars:
        return clean
    return clean[: max_chars - 1] + "…"


def main() -> int:
    parser = argparse.ArgumentParser(description="Generate annotated keyframe QA contact sheet.")
    parser.add_argument("--keyframes-dir", help="Directory containing PNG keyframes (legacy mode)")
    parser.add_argument("--manifest", help="Path to snap_manifest.json written by render-lesson-video.mjs")
    parser.add_argument("--out", required=True)
    parser.add_argument("--cols", type=int, default=3)
    parser.add_argument("--tile-w", type=int, default=640)
    parser.add_argument("--tile-h", type=int, default=360)
    parser.add_argument("--grid", action="store_true", help="Overlay 0.1-step normalized coordinate grid on each tile for spotlight/annotation anchoring")
    args = parser.parse_args()

    items: list[dict[str, object]] = []
    if args.manifest:
        manifest_path = pathlib.Path(args.manifest).resolve()
        base_dir = manifest_path.parent
        raw = json.loads(manifest_path.read_text(encoding="utf-8"))
        for entry in raw:
            img_path = base_dir / str(entry["file"])
            if img_path.exists():
                items.append(
                    {
                        "path": img_path,
                        "meta": f"{entry.get('shotId', '')}  |  {entry.get('sec', 0)}s ({int(round(float(entry.get('ratio', 0)) * 100))}%)  |  {entry.get('label', '')}",
                        "subtitle": str(entry.get("subtitle", "")),
                    }
                )
    elif args.keyframes_dir:
        kf_dir = pathlib.Path(args.keyframes_dir).resolve()
        for p in sorted(kf_dir.glob("*.png")):
            if p.name == "contact_sheet.png":
                continue
            items.append({"path": p, "meta": p.stem, "subtitle": ""})
    else:
        print("[ERR] Provide either --manifest or --keyframes-dir", file=sys.stderr)
        return 2

    if not items:
        print("[ERR] No PNG keyframes found to compose", file=sys.stderr)
        return 1

    cols = max(1, args.cols)
    rows = math.ceil(len(items) / cols)
    caption_h = 62
    pad = 8
    cell_w = args.tile_w + pad * 2
    cell_h = args.tile_h + caption_h + pad * 2

    grid = Image.new("RGB", (cols * cell_w, rows * cell_h), (9, 13, 24))
    draw = ImageDraw.Draw(grid)
    font_meta = load_cjk_font(15)
    font_sub = load_cjk_font(16)
    font_grid = load_cjk_font(11)

    for i, item in enumerate(items):
        col = i % cols
        row = i // cols
        x0 = col * cell_w + pad
        y0 = row * cell_h + pad

        im = Image.open(item["path"]).convert("RGB").resize((args.tile_w, args.tile_h), Image.Resampling.LANCZOS)
        if args.grid:
            overlay = Image.new("RGBA", (args.tile_w, args.tile_h), (0, 0, 0, 0))
            gdraw = ImageDraw.Draw(overlay)
            for step in range(1, 10):
                frac = step / 10.0
                gx = int(round(args.tile_w * frac))
                gy = int(round(args.tile_h * frac))
                line_col = (56, 189, 248, 125) if step == 5 else (148, 163, 184, 78)
                gdraw.line([(gx, 0), (gx, args.tile_h)], fill=line_col, width=1)
                gdraw.line([(0, gy), (args.tile_w, gy)], fill=line_col, width=1)
                gdraw.text((gx + 2, 3), f".{step}", fill=(253, 224, 71, 215), font=font_grid)
                gdraw.text((3, gy + 1), f".{step}", fill=(253, 224, 71, 215), font=font_grid)
            im = Image.alpha_composite(im.convert("RGBA"), overlay).convert("RGB")
        grid.paste(im, (x0, y0))

        bar_y0 = y0 + args.tile_h
        draw.rectangle([x0, bar_y0, x0 + args.tile_w, bar_y0 + caption_h], fill=(15, 23, 42))
        draw.rectangle([x0, y0, x0 + args.tile_w, bar_y0 + caption_h], outline=(51, 65, 85), width=1)

        meta_txt = truncate_text(str(item["meta"]), 64)
        plain_sub = re.sub(r"==([^=]+)==", r"\1", str(item["subtitle"] or ""))
        sub_txt = truncate_text(plain_sub or "(无字幕 / 静默停顿)", 38)
        draw.text((x0 + 10, bar_y0 + 7), meta_txt, fill=(56, 189, 248), font=font_meta)
        draw.text((x0 + 10, bar_y0 + 32), sub_txt, fill=(248, 250, 252), font=font_sub)

    out_path = pathlib.Path(args.out).resolve()
    out_path.parent.mkdir(parents=True, exist_ok=True)
    grid.save(out_path)
    print(f"[OK] Annotated contact sheet ({len(items)} frames, {cols}x{rows}) -> {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
